
const express = require('express');
const router = express.Router();
const pool = require('../database-pg');
const authenticateToken = require('../middleware/authMiddleware');

const {
    checkTransactionRisk,
    recordAudit
} = require('../utils/securityLogger');

// GET WALLET DETAILS
router.get('/', authenticateToken, async (req, res) => {
    try {
        const result = await pool.query(
            `SELECT id, user_id, balance, currency, created_at
             FROM wallets
             WHERE user_id = $1`,
            [req.user.id]
        );

        const wallet = result.rows[0];

        if (!wallet) {
            return res.status(404).json({
                message: 'Wallet not found'
            });
        }

        wallet.id = Number(wallet.id);
        wallet.user_id = Number(wallet.user_id);
        wallet.balance = Number(wallet.balance) / 100;

        res.json({
            message: 'Wallet details fetched successfully!',
            wallet
        });

    } catch (error) {
        console.error('Wallet fetch error:', error);
        res.status(500).json({
            message: 'Unable to fetch wallet details'
        });
    }
});


// POST ADD SIMULATED FUNDS
router.post('/fund', authenticateToken, async (req, res) => {
    const client = await pool.connect();
    let inTransaction = false;

    try {
        const { amount } = req.body;
        const userId = req.user.id;

        if (
            typeof amount !== 'number' ||
            !Number.isFinite(amount) ||
            amount <= 0 ||
            !Number.isSafeInteger(Math.round(amount * 100))
        ) {
            return res.status(400).json({
                message: 'Please provide a valid positive amount'
            });
        }

        const amountInPaise = Math.round(amount * 100);

        if (amountInPaise < 1) {
            return res.status(400).json({
                message: 'Minimum funding amount is ₹0.01'
            });
        }

        await client.query('BEGIN');
        inTransaction = true;

        const walletResult = await client.query(
            `SELECT id, balance
             FROM wallets
             WHERE user_id = $1
             FOR UPDATE`,
            [userId]
        );

        const wallet = walletResult.rows[0];

        if (!wallet) {
            throw new Error('WALLET_NOT_FOUND');
        }

        const newBalance = Number(wallet.balance) + amountInPaise;

        if (!Number.isSafeInteger(newBalance)) {
            throw new Error('BALANCE_LIMIT_EXCEEDED');
        }

        await client.query(
            `UPDATE wallets
             SET balance = $1
             WHERE id = $2`,
            [newBalance, wallet.id]
        );

        const transactionResult = await client.query(
            `INSERT INTO transactions
             (user_id, type, category, amount, description)
             VALUES ($1, 'Income', 'Wallet Funding', $2, $3)
             RETURNING id`,
            [userId, amountInPaise, 'Simulated wallet funding']
        );

        const transactionId = Number(transactionResult.rows[0].id);

        await client.query(
            `INSERT INTO wallet_ledger
             (wallet_id, transaction_id, entry_type,
              amount, balance_after, description)
             VALUES ($1, $2, 'credit', $3, $4, $5)`,
            [
                wallet.id,
                transactionId,
                amountInPaise,
                newBalance,
                'Simulated wallet funding'
            ]
        );

        await client.query('COMMIT');
        inTransaction = false;

        let riskFlags = [];

        try {
            riskFlags = await checkTransactionRisk(
                transactionId,
                userId,
                amountInPaise
            );

            await recordAudit(
                userId,
                'WALLET_FUNDED',
                'transaction',
                transactionId
            );

        } catch (securityError) {
            console.error('Wallet security logging error:', securityError);
        }

        res.status(201).json({
            message: 'Wallet funded successfully!',
            transactionId,
            amount: amountInPaise / 100,
            balance: newBalance / 100,
            currency: 'INR',
            riskFlags,
            flagged: riskFlags.length > 0
        });

    } catch (error) {
        if (inTransaction) {
            await client.query('ROLLBACK');
        }

        if (error.message === 'WALLET_NOT_FOUND') {
            return res.status(404).json({
                message: 'Wallet not found'
            });
        }

        if (error.message === 'BALANCE_LIMIT_EXCEEDED') {
            return res.status(400).json({
                message: 'Wallet balance limit exceeded'
            });
        }

        console.error('Wallet funding error:', error);

        res.status(500).json({
            message: 'Unable to add funds to wallet'
        });

    } finally {
        client.release();
    }
});


// POST RECORD PERSONAL EXPENSE
router.post('/expense', authenticateToken, async (req, res) => {
    const client = await pool.connect();
    let inTransaction = false;

    try {
        const { amount, category, description } = req.body;
        const userId = req.user.id;

        if (
            typeof amount !== 'number' ||
            !Number.isFinite(amount) ||
            amount <= 0 ||
            !Number.isSafeInteger(Math.round(amount * 100))
        ) {
            return res.status(400).json({
                message: 'Please provide a valid positive amount'
            });
        }

        if (
            typeof category !== 'string' ||
            !category.trim() ||
            category.trim().length > 50
        ) {
            return res.status(400).json({
                message: 'Please provide a valid expense category'
            });
        }

        if (
            description !== undefined &&
            (typeof description !== 'string' || description.length > 200)
        ) {
            return res.status(400).json({
                message: 'Description must be 200 characters or fewer'
            });
        }

        const amountInPaise = Math.round(amount * 100);
        const expenseCategory = category.trim();
        const expenseDescription =
            description?.trim() || `Personal expense - ${expenseCategory}`;

        if (amountInPaise < 1) {
            return res.status(400).json({
                message: 'Minimum expense amount is ₹0.01'
            });
        }

        await client.query('BEGIN');
        inTransaction = true;

        const walletResult = await client.query(
            `SELECT id, balance
             FROM wallets
             WHERE user_id = $1
             FOR UPDATE`,
            [userId]
        );

        const wallet = walletResult.rows[0];

        if (!wallet) {
            throw new Error('WALLET_NOT_FOUND');
        }

        const currentBalance = Number(wallet.balance);

        if (currentBalance < amountInPaise) {
            throw new Error('INSUFFICIENT_BALANCE');
        }

        const newBalance = currentBalance - amountInPaise;

        const transactionResult = await client.query(
            `INSERT INTO transactions
             (user_id, type, category, amount, description)
             VALUES ($1, 'Expense', $2, $3, $4)
             RETURNING id, created_at`,
            [
                userId,
                expenseCategory,
                amountInPaise,
                expenseDescription
            ]
        );

        const transactionId = Number(transactionResult.rows[0].id);

        await client.query(
            `UPDATE wallets
             SET balance = $1
             WHERE id = $2`,
            [newBalance, wallet.id]
        );

        await client.query(
            `INSERT INTO wallet_ledger
             (wallet_id, transaction_id, entry_type,
              amount, balance_after, description)
             VALUES ($1, $2, 'debit', $3, $4, $5)`,
            [
                wallet.id,
                transactionId,
                amountInPaise,
                newBalance,
                expenseDescription
            ]
        );

        const monthResult = await client.query(
            `SELECT TO_CHAR(created_at, 'YYYY-MM') AS month
             FROM transactions
             WHERE id = $1`,
            [transactionId]
        );

        const transactionMonth = monthResult.rows[0]?.month;

        if (transactionMonth) {
            await client.query(
                `UPDATE budgets
                 SET spent_minor_units =
                     GREATEST(0, spent_minor_units + $1)
                 WHERE user_id = $2
                 AND month = $3
                 AND category = $4`,
                [
                    amountInPaise,
                    userId,
                    transactionMonth,
                    expenseCategory
                ]
            );
        }

        await client.query('COMMIT');
        inTransaction = false;

        let riskFlags = [];

        try {
            riskFlags = await checkTransactionRisk(
                transactionId,
                userId,
                amountInPaise
            );

            await recordAudit(
                userId,
                'WALLET_EXPENSE_RECORDED',
                'transaction',
                transactionId
            );

        } catch (securityError) {
            console.error('Expense security logging error:', securityError);
        }

        res.status(201).json({
            message: 'Expense recorded successfully!',
            transactionId,
            amount: amountInPaise / 100,
            category: expenseCategory,
            balance: newBalance / 100,
            currency: 'INR',
            riskFlags,
            flagged: riskFlags.length > 0
        });

    } catch (error) {
        if (inTransaction) {
            await client.query('ROLLBACK');
        }

        if (error.message === 'WALLET_NOT_FOUND') {
            return res.status(404).json({
                message: 'Wallet not found'
            });
        }

        if (error.message === 'INSUFFICIENT_BALANCE') {
            return res.status(400).json({
                message: 'Insufficient wallet balance'
            });
        }

        console.error('Wallet expense error:', error);

        res.status(500).json({
            message: 'Unable to record expense'
        });

    } finally {
        client.release();
    }
});


// GET WALLET LEDGER HISTORY
router.get('/ledger', authenticateToken, async (req, res) => {
    try {
        const walletResult = await pool.query(
            `SELECT id
             FROM wallets
             WHERE user_id = $1`,
            [req.user.id]
        );

        const wallet = walletResult.rows[0];

        if (!wallet) {
            return res.status(404).json({
                message: 'Wallet not found'
            });
        }

        const result = await pool.query(
            `SELECT id, transaction_id, entry_type,
                    amount, balance_after, description, created_at
             FROM wallet_ledger
             WHERE wallet_id = $1
             ORDER BY id DESC`,
            [wallet.id]
        );

        const entries = result.rows.map(entry => ({
            ...entry,
            id: Number(entry.id),
            transaction_id: entry.transaction_id === null
                ? null : Number(entry.transaction_id),
            amount: Number(entry.amount) / 100,
            balance_after: Number(entry.balance_after) / 100
        }));

        res.json({
            message: 'Wallet ledger fetched successfully!',
            count: entries.length,
            entries
        });

    } catch (error) {
        console.error('Wallet ledger error:', error);

        res.status(500).json({
            message: 'Unable to fetch wallet ledger'
        });
    }
});

module.exports = router;
