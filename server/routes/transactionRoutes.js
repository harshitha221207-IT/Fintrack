
const express = require('express');
const pool = require('../database-pg');
const authenticateToken = require('../middleware/authMiddleware');

const {
    checkTransactionRisk,
    recordAudit
} = require('../utils/securityLogger');

const router = express.Router();

// UPDATE MONTHLY BUDGET SPENDING
async function updateBudgetSpending(
    client,
    userId,
    transactionId,
    category,
    amountInPaise
) {
    const transaction = await client.query(
        `SELECT TO_CHAR(created_at, 'YYYY-MM') AS month
         FROM transactions
         WHERE id = $1 AND user_id = $2`,
        [transactionId, userId]
    );

    if (!transaction.rows[0]) return;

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
            transaction.rows[0].month,
            category
        ]
    );
}

// FORMAT TRANSACTION
function formatTransaction(transaction) {
    return {
        ...transaction,
        id: Number(transaction.id),
        user_id: Number(transaction.user_id),
        amount: Number(transaction.amount) / 100,
        reversal_of: transaction.reversal_of === null
            ? null
            : Number(transaction.reversal_of)
    };
}


// --------------------------------------------------
// ADD TRANSACTION
// POST /api/transactions/add
// --------------------------------------------------

router.post('/add', authenticateToken, async (req, res) => {
    const client = await pool.connect();
    let inTransaction = false;

    try {
        const { type, category, amount, description } = req.body;
        const userId = req.user.id;

        if (!type || !category || amount === undefined) {
            return res.status(400).json({
                message: 'Type, category and amount are required.'
            });
        }

        if (!['Income', 'Expense'].includes(type)) {
            return res.status(400).json({
                message: 'Type must be Income or Expense.'
            });
        }

        if (
            typeof amount !== 'number' ||
            !Number.isFinite(amount) ||
            amount <= 0
        ) {
            return res.status(400).json({
                message: 'Enter a valid amount greater than zero.'
            });
        }

        if (typeof category !== 'string' || !category.trim()) {
            return res.status(400).json({
                message: 'Enter a valid category.'
            });
        }

        const amountInPaise = Math.round(amount * 100);

        if (!Number.isSafeInteger(amountInPaise) || amountInPaise <= 0) {
            return res.status(400).json({
                message: 'Amount is outside the supported range.'
            });
        }

        if (
            description !== undefined &&
            description !== null &&
            typeof description !== 'string'
        ) {
            return res.status(400).json({
                message: 'Description must be text.'
            });
        }

        await client.query('BEGIN');
        inTransaction = true;

        const walletResult = await client.query(
            `SELECT * FROM wallets
             WHERE user_id = $1
             FOR UPDATE`,
            [userId]
        );

        const wallet = walletResult.rows[0];

        if (!wallet) {
            throw new Error('WALLET_NOT_FOUND');
        }

        const currentBalance = Number(wallet.balance);

        let newBalance;

        if (type === 'Income') {
            newBalance = currentBalance + amountInPaise;
        } else {
            newBalance = currentBalance - amountInPaise;

            if (newBalance < 0) {
                throw new Error('INSUFFICIENT_BALANCE');
            }
        }

        if (!Number.isSafeInteger(newBalance)) {
            throw new Error('BALANCE_OVERFLOW');
        }

        await client.query(
            `UPDATE wallets
             SET balance = $1
             WHERE user_id = $2`,
            [newBalance, userId]
        );

        const result = await client.query(
            `INSERT INTO transactions
             (user_id, type, category, amount, description)
             VALUES ($1, $2, $3, $4, $5)
             RETURNING id`,
            [
                userId,
                type,
                category.trim(),
                amountInPaise,
                description ? description.trim() : null
            ]
        );

        const transactionId = Number(result.rows[0].id);

        await client.query(
            `INSERT INTO wallet_ledger
             (wallet_id, transaction_id, entry_type,
              amount, balance_after, description)
             VALUES ($1, $2, $3, $4, $5, $6)`,
            [
                wallet.id,
                transactionId,
                type === 'Income' ? 'credit' : 'debit',
                amountInPaise,
                newBalance,
                description ? description.trim() : category.trim()
            ]
        );

        if (type === 'Expense') {
            await updateBudgetSpending(
                client,
                userId,
                transactionId,
                category.trim(),
                amountInPaise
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
                'TRANSACTION_CREATED',
                'transaction',
                transactionId
            );

        } catch (securityError) {
            console.error(
                'Transaction security logging error:',
                securityError
            );
        }

        return res.status(201).json({
            message: 'Transaction added successfully!',
            transactionId,
            amount,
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
                message: 'Wallet not found.'
            });
        }

        if (error.message === 'INSUFFICIENT_BALANCE') {
            return res.status(400).json({
                message: 'Insufficient wallet balance.'
            });
        }

        if (error.message === 'BALANCE_OVERFLOW') {
            return res.status(400).json({
                message: 'Wallet balance exceeds the supported limit.'
            });
        }

        console.error('Add transaction error:', error);

        return res.status(500).json({
            message: 'Something went wrong while adding the transaction.'
        });

    } finally {
        client.release();
    }
});


// --------------------------------------------------
// VIEW, SEARCH, FILTER AND PAGINATE TRANSACTIONS
// GET /api/transactions/all
// --------------------------------------------------

router.get('/all', authenticateToken, async (req, res) => {
    try {
        const userId = req.user.id;

        const page = Number(req.query.page || 1);
        const limit = Number(req.query.limit || 10);

        if (
            !Number.isInteger(page) || page < 1 ||
            !Number.isInteger(limit) || limit < 1 || limit > 100
        ) {
            return res.status(400).json({
                message: 'Page must be positive and limit must be between 1 and 100.'
            });
        }

        const { type, category, search } = req.query;

        if (type && !['Income', 'Expense'].includes(type)) {
            return res.status(400).json({
                message: 'Invalid transaction type filter.'
            });
        }

        const conditions = ['user_id = $1'];
        const parameters = [userId];

        if (type) {
            parameters.push(type);
            conditions.push(`type = $${parameters.length}`);
        }

        if (category) {
            parameters.push(category);
            conditions.push(`category = $${parameters.length}`);
        }

        if (search) {
            parameters.push(`%${search}%`);
            const searchIndex = parameters.length;

            conditions.push(
                `(category ILIKE $${searchIndex}
                  OR description ILIKE $${searchIndex})`
            );
        }

        const whereClause = conditions.join(' AND ');

        const countResult = await pool.query(
            `SELECT COUNT(*)::int AS total
             FROM transactions
             WHERE ${whereClause}`,
            parameters
        );

        const total = countResult.rows[0].total;
        const totalPages = Math.ceil(total / limit);
        const offset = (page - 1) * limit;

        const result = await pool.query(
            `SELECT *
             FROM transactions
             WHERE ${whereClause}
             ORDER BY created_at DESC, id DESC
             LIMIT $${parameters.length + 1}
             OFFSET $${parameters.length + 2}`,
            [...parameters, limit, offset]
        );

        return res.status(200).json({
            message: 'Transactions fetched successfully!',
            pagination: {
                total,
                page,
                limit,
                totalPages
            },
            transactions: result.rows.map(formatTransaction)
        });

    } catch (error) {
        console.error('Fetch transactions error:', error);

        return res.status(500).json({
            message: 'Something went wrong while fetching transactions.'
        });
    }
});


// --------------------------------------------------
// FINANCIAL SUMMARY
// GET /api/transactions/summary
// --------------------------------------------------

router.get('/summary', authenticateToken, async (req, res) => {
    try {
        const result = await pool.query(
            `SELECT
                COALESCE(
                    SUM(CASE WHEN type = 'Income' THEN amount ELSE 0 END),
                    0
                ) AS "totalIncome",

                COALESCE(
                    SUM(CASE WHEN type = 'Expense' THEN amount ELSE 0 END),
                    0
                ) AS "totalExpenses"

             FROM transactions
             WHERE user_id = $1`,
            [req.user.id]
        );

        const totalIncome = Number(result.rows[0].totalIncome);
        const totalExpenses = Number(result.rows[0].totalExpenses);

        return res.status(200).json({
            message: 'Financial summary fetched successfully!',
            totalIncome: totalIncome / 100,
            totalExpenses: totalExpenses / 100,
            balance: (totalIncome - totalExpenses) / 100,
            currency: 'INR'
        });

    } catch (error) {
        console.error('Summary error:', error);

        return res.status(500).json({
            message: 'Something went wrong while fetching the summary.'
        });
    }
});


// --------------------------------------------------
// REVERSE TRANSACTION
// POST /api/transactions/reverse/:id
// --------------------------------------------------

router.post('/reverse/:id', authenticateToken, async (req, res) => {
    const client = await pool.connect();
    let inTransaction = false;

    try {
        const transactionId = Number(req.params.id);
        const userId = req.user.id;

        if (!Number.isSafeInteger(transactionId) || transactionId <= 0) {
            return res.status(400).json({
                message: 'Invalid transaction ID.'
            });
        }

        await client.query('BEGIN');
        inTransaction = true;

        const originalResult = await client.query(
            `SELECT *
             FROM transactions
             WHERE id = $1 AND user_id = $2
             FOR UPDATE`,
            [transactionId, userId]
        );

        const original = originalResult.rows[0];

        if (!original) {
            throw new Error('TRANSACTION_NOT_FOUND');
        }

        if (original.reversal_of !== null) {
            throw new Error('REVERSAL_CANNOT_BE_REVERSED');
        }

        if (original.category === 'Money Transfer') {
            throw new Error('TRANSFER_CANNOT_BE_REVERSED');
        }

        const existingReversal = await client.query(
            `SELECT id
             FROM transactions
             WHERE reversal_of = $1`,
            [transactionId]
        );

        if (existingReversal.rows.length > 0) {
            throw new Error('ALREADY_REVERSED');
        }

        const walletResult = await client.query(
            `SELECT *
             FROM wallets
             WHERE user_id = $1
             FOR UPDATE`,
            [userId]
        );

        const wallet = walletResult.rows[0];

        if (!wallet) {
            throw new Error('WALLET_NOT_FOUND');
        }

        const amountInPaise = Number(original.amount);

        const balanceChange = original.type === 'Income'
            ? -amountInPaise
            : amountInPaise;

        const currentBalance = Number(wallet.balance);
        const newBalance = currentBalance + balanceChange;

        if (!Number.isSafeInteger(newBalance) || newBalance < 0) {
            throw new Error('INSUFFICIENT_REVERSAL_BALANCE');
        }

        await client.query(
            `UPDATE wallets
             SET balance = $1
             WHERE id = $2`,
            [newBalance, wallet.id]
        );

        const reversalType = original.type === 'Income'
            ? 'Expense'
            : 'Income';

        const reversalResult = await client.query(
            `INSERT INTO transactions
             (user_id, type, category, amount, description, reversal_of)
             VALUES ($1, $2, $3, $4, $5, $6)
             RETURNING id`,
            [
                userId,
                reversalType,
                original.category,
                amountInPaise,
                `Reversal of transaction #${transactionId}`,
                transactionId
            ]
        );

        const reversalId = Number(reversalResult.rows[0].id);

        await client.query(
            `INSERT INTO wallet_ledger
             (wallet_id, transaction_id, entry_type,
              amount, balance_after, description)
             VALUES ($1, $2, $3, $4, $5, $6)`,
            [
                wallet.id,
                reversalId,
                reversalType === 'Income' ? 'credit' : 'debit',
                amountInPaise,
                newBalance,
                `Reversal of transaction #${transactionId}`
            ]
        );

        if (original.type === 'Expense') {
            await updateBudgetSpending(
                client,
                userId,
                transactionId,
                original.category,
                -amountInPaise
            );
        } else {
            await updateBudgetSpending(
                client,
                userId,
                reversalId,
                original.category,
                amountInPaise
            );
        }

        await client.query('COMMIT');
        inTransaction = false;

        try {
            await recordAudit(
                userId,
                'TRANSACTION_REVERSED',
                'transaction',
                reversalId
            );
        } catch (securityError) {
            console.error('Reversal audit logging error:', securityError);
        }

        return res.status(201).json({
            message: 'Transaction reversed successfully!',
            originalTransactionId: transactionId,
            reversalTransactionId: reversalId,
            reversedAmount: amountInPaise / 100,
            newBalance: newBalance / 100,
            currency: 'INR'
        });

    } catch (error) {
        if (inTransaction) {
            await client.query('ROLLBACK');
        }

        if (error.code === '23505') {
            return res.status(409).json({
                message: 'This transaction has already been reversed.'
            });
        }

        if (error.message === 'TRANSACTION_NOT_FOUND') {
            return res.status(404).json({
                message: 'Transaction not found.'
            });
        }

        if (error.message === 'REVERSAL_CANNOT_BE_REVERSED') {
            return res.status(400).json({
                message: 'A reversal transaction cannot be reversed.'
            });
        }

        if (error.message === 'TRANSFER_CANNOT_BE_REVERSED') {
            return res.status(400).json({
                message: 'Money transfers must be reversed through the transfer reversal process.'
            });
        }

        if (error.message === 'ALREADY_REVERSED') {
            return res.status(409).json({
                message: 'This transaction has already been reversed.'
            });
        }

        if (error.message === 'WALLET_NOT_FOUND') {
            return res.status(404).json({
                message: 'Wallet not found.'
            });
        }

        if (error.message === 'INSUFFICIENT_REVERSAL_BALANCE') {
            return res.status(400).json({
                message: 'Insufficient wallet balance to reverse this transaction.'
            });
        }

        console.error('Reverse transaction error:', error);

        return res.status(500).json({
            message: 'Something went wrong while reversing the transaction.'
        });

    } finally {
        client.release();
    }
});


// --------------------------------------------------
// DISABLE EDITING
// PUT /api/transactions/update/:id
// --------------------------------------------------

router.put('/update/:id', authenticateToken, (req, res) => {
    return res.status(405).json({
        message: 'Financial transactions cannot be edited. Create a reversal and add a new transaction instead.'
    });
});


// --------------------------------------------------
// DISABLE DELETION
// DELETE /api/transactions/delete/:id
// --------------------------------------------------

router.delete('/delete/:id', authenticateToken, (req, res) => {
    return res.status(405).json({
        message: 'Financial transactions cannot be deleted. Use the reversal endpoint instead.'
    });
});

module.exports = router;
