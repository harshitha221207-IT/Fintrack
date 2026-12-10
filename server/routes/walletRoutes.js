
const express = require('express');
const router = express.Router();
const db = require('../database');
const authenticateToken = require('../middleware/authMiddleware');

const {
    checkTransactionRisk,
    recordAudit
} = require('../utils/securityLogger');

// GET Wallet Details
router.get('/', authenticateToken, (req, res) => {
    try {
        const wallet = db.prepare(`
            SELECT id, user_id, balance, currency, created_at
            FROM wallets
            WHERE user_id = ?
        `).get(req.user.id);

        if (!wallet) {
            return res.status(404).json({
                message: 'Wallet not found'
            });
        }

        res.json({
            message: 'Wallet details fetched successfully!',
            wallet: {
                ...wallet,
                balance: wallet.balance / 100
            }
        });

    } catch (error) {
        console.error('Wallet fetch error:', error);
        res.status(500).json({
            message: 'Unable to fetch wallet details'
        });
    }
});

// POST Add Simulated Funds
router.post('/fund', authenticateToken, (req, res) => {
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

        const fundWallet = db.transaction(() => {

            const wallet = db.prepare(`
                SELECT id, balance
                FROM wallets
                WHERE user_id = ?
            `).get(userId);

            if (!wallet) {
                throw new Error('WALLET_NOT_FOUND');
            }

            const newBalance = wallet.balance + amountInPaise;

            if (!Number.isSafeInteger(newBalance)) {
                throw new Error('BALANCE_LIMIT_EXCEEDED');
            }

            // Update wallet balance
            db.prepare(`
                UPDATE wallets
                SET balance = ?
                WHERE id = ?
            `).run(newBalance, wallet.id);

            // Create income transaction
            const transactionResult = db.prepare(`
                INSERT INTO transactions
                (user_id, type, category, amount, description)
                VALUES (?, 'Income', 'Wallet Funding', ?, ?)
            `).run(
                userId,
                amountInPaise,
                'Simulated wallet funding'
            );

            const transactionId = transactionResult.lastInsertRowid;

            // Create wallet ledger credit entry
            db.prepare(`
                INSERT INTO wallet_ledger
                (wallet_id, transaction_id, entry_type,
                 amount, balance_after, description)
                VALUES (?, ?, 'credit', ?, ?, ?)
            `).run(
                wallet.id,
                transactionId,
                amountInPaise,
                newBalance,
                'Simulated wallet funding'
            );

            return {
                transactionId,
                newBalance
            };
        });

        // Execute wallet funding database transaction
        const result = fundWallet();

        // Security checks after successful funding
        let riskFlags = [];

        try {
            riskFlags = checkTransactionRisk(
                result.transactionId,
                userId,
                amountInPaise
            );

            recordAudit(
                userId,
                'WALLET_FUNDED',
                'transaction',
                result.transactionId
            );

        } catch (securityError) {
            console.error('Wallet security logging error:', securityError);
        }

        res.status(201).json({
            message: 'Wallet funded successfully!',
            transactionId: result.transactionId,
            amount: amountInPaise / 100,
            balance: result.newBalance / 100,
            currency: 'INR',
            riskFlags,
            flagged: riskFlags.length > 0
        });

    } catch (error) {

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
    }
});

// POST Record Personal Expense
router.post('/expense', authenticateToken, (req, res) => {
    try {
        const { amount, category, description } = req.body;
        const userId = req.user.id;

        // Validate expense details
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

        // Perform all financial updates atomically
        const recordExpense = db.transaction(() => {

            const wallet = db.prepare(`
                SELECT id, balance
                FROM wallets
                WHERE user_id = ?
            `).get(userId);

            if (!wallet) {
                throw new Error('WALLET_NOT_FOUND');
            }

            if (wallet.balance < amountInPaise) {
                throw new Error('INSUFFICIENT_BALANCE');
            }

            const newBalance = wallet.balance - amountInPaise;

            // Create expense transaction
            const transactionResult = db.prepare(`
                INSERT INTO transactions
                (user_id, type, category, amount, description)
                VALUES (?, 'Expense', ?, ?, ?)
            `).run(
                userId,
                expenseCategory,
                amountInPaise,
                expenseDescription
            );

            const transactionId = transactionResult.lastInsertRowid;

            // Deduct amount from wallet
            db.prepare(`
                UPDATE wallets
                SET balance = ?
                WHERE id = ?
            `).run(newBalance, wallet.id);

            // Create wallet ledger debit entry
            db.prepare(`
                INSERT INTO wallet_ledger
                (wallet_id, transaction_id, entry_type,
                 amount, balance_after, description)
                VALUES (?, ?, 'debit', ?, ?, ?)
            `).run(
                wallet.id,
                transactionId,
                amountInPaise,
                newBalance,
                expenseDescription
            );

            // Update matching monthly budget, if one exists
            const transactionMonth = db.prepare(`
                SELECT strftime('%Y-%m', created_at, 'localtime') AS month
                FROM transactions
                WHERE id = ?
            `).get(transactionId);

            if (transactionMonth?.month) {
                db.prepare(`
                    UPDATE budgets
                    SET spent_minor_units =
                        MAX(0, spent_minor_units + ?)
                    WHERE user_id = ?
                    AND month = ?
                    AND category = ?
                `).run(
                    amountInPaise,
                    userId,
                    transactionMonth.month,
                    expenseCategory
                );
            }

            return {
                transactionId,
                newBalance
            };
        });

        const result = recordExpense();

        // Security checks after successful expense
        let riskFlags = [];

        try {
            riskFlags = checkTransactionRisk(
                result.transactionId,
                userId,
                amountInPaise
            );

            recordAudit(
                userId,
                'WALLET_EXPENSE_RECORDED',
                'transaction',
                result.transactionId
            );

        } catch (securityError) {
            console.error('Expense security logging error:', securityError);
        }

        res.status(201).json({
            message: 'Expense recorded successfully!',
            transactionId: result.transactionId,
            amount: amountInPaise / 100,
            category: expenseCategory,
            balance: result.newBalance / 100,
            currency: 'INR',
            riskFlags,
            flagged: riskFlags.length > 0
        });

    } catch (error) {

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
    }
});

// GET Wallet Ledger History
router.get('/ledger', authenticateToken, (req, res) => {
    try {
        const userId = req.user.id;

        const wallet = db.prepare(`
            SELECT id FROM wallets
            WHERE user_id = ?
        `).get(userId);

        if (!wallet) {
            return res.status(404).json({
                message: 'Wallet not found'
            });
        }

        const entries = db.prepare(`
            SELECT
                id,
                transaction_id,
                entry_type,
                amount,
                balance_after,
                description,
                created_at
            FROM wallet_ledger
            WHERE wallet_id = ?
            ORDER BY id DESC
        `).all(wallet.id);

        res.json({
            message: 'Wallet ledger fetched successfully!',
            count: entries.length,
            entries: entries.map(entry => ({
                ...entry,
                amount: entry.amount / 100,
                balance_after: entry.balance_after / 100
            }))
        });

    } catch (error) {
        console.error('Wallet ledger error:', error);

        res.status(500).json({
            message: 'Unable to fetch wallet ledger'
        });
    }
});

module.exports = router;
