
const express = require('express');
const db = require('../database');
const authenticateToken = require('../middleware/authMiddleware');
const {
    checkTransactionRisk,
    recordAudit
} = require('../utils/securityLogger');

const router = express.Router();

// Update monthly budget spending
function updateBudgetSpending(userId, transactionId, category, amountInPaise) {
    const transaction = db.prepare(`
        SELECT strftime('%Y-%m', created_at, 'localtime') AS month
        FROM transactions
        WHERE id = ? AND user_id = ?
    `).get(transactionId, userId);

    if (!transaction) return;

    db.prepare(`
        UPDATE budgets
        SET spent_minor_units = MAX(0, spent_minor_units + ?)
        WHERE user_id = ?
        AND month = ?
        AND category = ?
    `).run(
        amountInPaise,
        userId,
        transaction.month,
        category
    );
}

// Convert stored paise amounts to rupees
function formatTransaction(transaction) {
    return {
        ...transaction,
        amount: transaction.amount / 100
    };
}

// --------------------------------------------------
// ADD TRANSACTION
// POST /api/transactions/add
// --------------------------------------------------

router.post('/add', authenticateToken, (req, res) => {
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

        const wallet = db.prepare(`
            SELECT * FROM wallets WHERE user_id = ?
        `).get(userId);

        if (!wallet) {
            return res.status(404).json({
                message: 'Wallet not found.'
            });
        }

        const addTransaction = db.transaction(() => {
            let newBalance;

            if (type === 'Income') {
                newBalance = wallet.balance + amountInPaise;

                if (!Number.isSafeInteger(newBalance)) {
                    throw new Error('BALANCE_OVERFLOW');
                }

                db.prepare(`
                    UPDATE wallets
                    SET balance = ?
                    WHERE user_id = ?
                `).run(newBalance, userId);

            } else {
                newBalance = wallet.balance - amountInPaise;

                if (newBalance < 0) {
                    throw new Error('INSUFFICIENT_BALANCE');
                }

                db.prepare(`
                    UPDATE wallets
                    SET balance = ?
                    WHERE user_id = ?
                `).run(newBalance, userId);
            }

            const result = db.prepare(`
                INSERT INTO transactions
                (user_id, type, category, amount, description)
                VALUES (?, ?, ?, ?, ?)
            `).run(
                userId,
                type,
                category.trim(),
                amountInPaise,
                description ? description.trim() : null
            );

            const transactionId = Number(result.lastInsertRowid);

            db.prepare(`
                INSERT INTO wallet_ledger
                (wallet_id, transaction_id, entry_type,
                 amount, balance_after, description)
                VALUES (?, ?, ?, ?, ?, ?)
            `).run(
                wallet.id,
                transactionId,
                type === 'Income' ? 'credit' : 'debit',
                amountInPaise,
                newBalance,
                description ? description.trim() : category.trim()
            );

            if (type === 'Expense') {
                updateBudgetSpending(
                    userId,
                    transactionId,
                    category.trim(),
                    amountInPaise
                );
            }

            return {
                transactionId,
                newBalance
            };
        });

        const result = addTransaction();

        // Security checks after successful transaction
        let riskFlags = [];

        try {
            riskFlags = checkTransactionRisk(
                result.transactionId,
                userId,
                amountInPaise
            );

            recordAudit(
                userId,
                'TRANSACTION_CREATED',
                'transaction',
                result.transactionId
            );
        } catch (securityError) {
            console.error('Transaction security logging error:', securityError);
        }

        return res.status(201).json({
            message: 'Transaction added successfully!',
            transactionId: result.transactionId,
            amount,
            balance: result.newBalance / 100,
            currency: 'INR',
            riskFlags,
            flagged: riskFlags.length > 0
        });

    } catch (error) {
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
    }
});


// --------------------------------------------------
// VIEW, SEARCH, FILTER AND PAGINATE TRANSACTIONS
// GET /api/transactions/all
// --------------------------------------------------

router.get('/all', authenticateToken, (req, res) => {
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

        const conditions = ['user_id = ?'];
        const parameters = [userId];

        if (type) {
            conditions.push('type = ?');
            parameters.push(type);
        }

        if (category) {
            conditions.push('category = ?');
            parameters.push(category);
        }

        if (search) {
            conditions.push('(category LIKE ? OR description LIKE ?)');
            parameters.push(`%${search}%`, `%${search}%`);
        }

        const whereClause = conditions.join(' AND ');

        const countResult = db.prepare(`
            SELECT COUNT(*) AS total
            FROM transactions
            WHERE ${whereClause}
        `).get(...parameters);

        const total = countResult.total;
        const totalPages = Math.ceil(total / limit);
        const offset = (page - 1) * limit;

        const transactions = db.prepare(`
            SELECT *
            FROM transactions
            WHERE ${whereClause}
            ORDER BY created_at DESC, id DESC
            LIMIT ? OFFSET ?
        `).all(...parameters, limit, offset);

        return res.status(200).json({
            message: 'Transactions fetched successfully!',
            pagination: {
                total,
                page,
                limit,
                totalPages
            },
            transactions: transactions.map(formatTransaction)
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

router.get('/summary', authenticateToken, (req, res) => {
    try {
        const summary = db.prepare(`
            SELECT
                COALESCE(
                    SUM(CASE WHEN type = 'Income' THEN amount ELSE 0 END),
                    0
                ) AS totalIncome,

                COALESCE(
                    SUM(CASE WHEN type = 'Expense' THEN amount ELSE 0 END),
                    0
                ) AS totalExpenses

            FROM transactions
            WHERE user_id = ?
        `).get(req.user.id);

        const totalIncome = summary.totalIncome;
        const totalExpenses = summary.totalExpenses;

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

router.post('/reverse/:id', authenticateToken, (req, res) => {
    try {
        const transactionId = Number(req.params.id);
        const userId = req.user.id;

        if (!Number.isSafeInteger(transactionId) || transactionId <= 0) {
            return res.status(400).json({
                message: 'Invalid transaction ID.'
            });
        }

        const original = db.prepare(`
            SELECT *
            FROM transactions
            WHERE id = ? AND user_id = ?
        `).get(transactionId, userId);

        if (!original) {
            return res.status(404).json({
                message: 'Transaction not found.'
            });
        }

        if (
            original.reversal_of !== null &&
            original.reversal_of !== undefined
        ) {
            return res.status(400).json({
                message: 'A reversal transaction cannot be reversed.'
            });
        }

        if (original.category === 'Money Transfer') {
            return res.status(400).json({
                message: 'Money transfers must be reversed through the transfer reversal process.'
            });
        }

        const existingReversal = db.prepare(`
            SELECT id
            FROM transactions
            WHERE reversal_of = ?
        `).get(transactionId);

        if (existingReversal) {
            return res.status(409).json({
                message: 'This transaction has already been reversed.',
                reversalTransactionId: existingReversal.id
            });
        }

        const wallet = db.prepare(`
            SELECT * FROM wallets WHERE user_id = ?
        `).get(userId);

        if (!wallet) {
            return res.status(404).json({
                message: 'Wallet not found.'
            });
        }

        const amountInPaise = original.amount;

        const balanceChange = original.type === 'Income'
            ? -amountInPaise
            : amountInPaise;

        const newBalance = wallet.balance + balanceChange;

        if (!Number.isSafeInteger(newBalance) || newBalance < 0) {
            return res.status(400).json({
                message: 'Insufficient wallet balance to reverse this transaction.'
            });
        }

        const reverseTransaction = db.transaction(() => {
            const walletUpdate = db.prepare(`
                UPDATE wallets
                SET balance = ?
                WHERE user_id = ? AND balance = ?
            `).run(newBalance, userId, wallet.balance);

            if (walletUpdate.changes === 0) {
                throw new Error('WALLET_UPDATE_FAILED');
            }

            const reversalType = original.type === 'Income'
                ? 'Expense'
                : 'Income';

            const reversalResult = db.prepare(`
                INSERT INTO transactions
                (user_id, type, category, amount, description, reversal_of)
                VALUES (?, ?, ?, ?, ?, ?)
            `).run(
                userId,
                reversalType,
                original.category,
                amountInPaise,
                `Reversal of transaction #${transactionId}`,
                transactionId
            );

            const reversalId = Number(reversalResult.lastInsertRowid);

            db.prepare(`
                INSERT INTO wallet_ledger
                (wallet_id, transaction_id, entry_type,
                 amount, balance_after, description)
                VALUES (?, ?, ?, ?, ?, ?)
            `).run(
                wallet.id,
                reversalId,
                reversalType === 'Income' ? 'credit' : 'debit',
                amountInPaise,
                newBalance,
                `Reversal of transaction #${transactionId}`
            );

            if (original.type === 'Expense') {
                updateBudgetSpending(
                    userId,
                    transactionId,
                    original.category,
                    -amountInPaise
                );
            } else {
                updateBudgetSpending(
                    userId,
                    reversalId,
                    original.category,
                    amountInPaise
                );
            }

            return reversalId;
        });

        const reversalId = reverseTransaction();

        try {
            recordAudit(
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
        if (error.code === 'SQLITE_CONSTRAINT_UNIQUE') {
            return res.status(409).json({
                message: 'This transaction has already been reversed.'
            });
        }

        if (error.message === 'WALLET_UPDATE_FAILED') {
            return res.status(409).json({
                message: 'Wallet changed during reversal. Please try again.'
            });
        }

        console.error('Reverse transaction error:', error);

        return res.status(500).json({
            message: 'Something went wrong while reversing the transaction.'
        });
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
