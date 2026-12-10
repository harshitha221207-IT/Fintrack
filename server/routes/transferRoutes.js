
const express = require('express');
const pool = require('../database-pg');
const authenticateToken = require('../middleware/authMiddleware');

const {
    checkTransactionRisk,
    recordAudit
} = require('../utils/securityLogger');

const router = express.Router();

// SEND MONEY
router.post('/send', authenticateToken, async (req, res) => {
    const { receiver_id, amount } = req.body;
    const senderId = Number(req.user.id);
    const receiverId = Number(receiver_id);
    const idempotencyKey = req.get('Idempotency-Key');

    if (!Number.isSafeInteger(receiverId) || receiverId <= 0) {
        return res.status(400).json({
            message: 'Please provide a valid receiver ID.'
        });
    }

    if (
        typeof amount !== 'number' ||
        !Number.isFinite(amount) ||
        amount <= 0 ||
        !Number.isSafeInteger(Math.round(amount * 100))
    ) {
        return res.status(400).json({
            message: 'Please provide a valid amount.'
        });
    }

    const amountInPaise = Math.round(amount * 100);

    if (amountInPaise < 1) {
        return res.status(400).json({
            message: 'Minimum transfer amount is ₹0.01'
        });
    }

    if (
        typeof idempotencyKey !== 'string' ||
        idempotencyKey.trim().length < 8 ||
        idempotencyKey.length > 128
    ) {
        return res.status(400).json({
            message: 'A valid Idempotency-Key header is required.'
        });
    }

    if (receiverId === senderId) {
        return res.status(400).json({
            message: 'You cannot transfer money to yourself.'
        });
    }

    const client = await pool.connect();
    let inTransaction = false;

    try {
        await client.query('BEGIN');
        inTransaction = true;

        // Check whether this request was already processed
        const existingResult = await client.query(
            `SELECT *
             FROM transfers
             WHERE idempotency_key = $1`,
            [idempotencyKey]
        );

        if (existingResult.rows.length > 0) {
            const existing = existingResult.rows[0];

            if (
                Number(existing.sender_id) !== senderId ||
                Number(existing.receiver_id) !== receiverId ||
                Number(existing.amount) !== amountInPaise
            ) {
                throw new Error('IDEMPOTENCY_CONFLICT');
            }

            await client.query('COMMIT');
            inTransaction = false;

            return res.status(200).json({
                message: 'Transfer was already processed.',
                duplicate: true,
                transferId: Number(existing.id),
                amount: Number(existing.amount) / 100,
                status: existing.status
            });
        }

        // Check receiver exists
        const receiverResult = await client.query(
            'SELECT id FROM users WHERE id = $1',
            [receiverId]
        );

        if (receiverResult.rows.length === 0) {
            throw new Error('RECEIVER_NOT_FOUND');
        }

        // Lock both wallets in a consistent order
        const walletsResult = await client.query(
            `SELECT id, user_id, balance
             FROM wallets
             WHERE user_id IN ($1, $2)
             ORDER BY user_id
             FOR UPDATE`,
            [senderId, receiverId]
        );

        const senderWallet = walletsResult.rows.find(
            wallet => Number(wallet.user_id) === senderId
        );

        const receiverWallet = walletsResult.rows.find(
            wallet => Number(wallet.user_id) === receiverId
        );

        if (!senderWallet || !receiverWallet) {
            throw new Error('WALLET_NOT_FOUND');
        }

        const senderBalance = Number(senderWallet.balance);
        const receiverBalance = Number(receiverWallet.balance);

        if (senderBalance < amountInPaise) {
            throw new Error('INSUFFICIENT_BALANCE');
        }

        const newSenderBalance = senderBalance - amountInPaise;
        const newReceiverBalance = receiverBalance + amountInPaise;

        if (
            !Number.isSafeInteger(newSenderBalance) ||
            !Number.isSafeInteger(newReceiverBalance)
        ) {
            throw new Error('BALANCE_LIMIT_EXCEEDED');
        }

        // Debit sender
        await client.query(
            'UPDATE wallets SET balance = $1 WHERE id = $2',
            [newSenderBalance, senderWallet.id]
        );

        // Credit receiver
        await client.query(
            'UPDATE wallets SET balance = $1 WHERE id = $2',
            [newReceiverBalance, receiverWallet.id]
        );

        // Create sender expense transaction
        const senderTransaction = await client.query(
            `INSERT INTO transactions
             (user_id, type, category, amount, description)
             VALUES ($1, 'Expense', 'Money Transfer', $2, $3)
             RETURNING id`,
            [
                senderId,
                amountInPaise,
                `Transfer to user ${receiverId}`
            ]
        );

        // Create receiver income transaction
        const receiverTransaction = await client.query(
            `INSERT INTO transactions
             (user_id, type, category, amount, description)
             VALUES ($1, 'Income', 'Money Transfer', $2, $3)
             RETURNING id`,
            [
                receiverId,
                amountInPaise,
                `Transfer from user ${senderId}`
            ]
        );

        // Create transfer record
        const transferResult = await client.query(
            `INSERT INTO transfers
             (sender_id, receiver_id, amount, status, idempotency_key)
             VALUES ($1, $2, $3, 'completed', $4)
             RETURNING id`,
            [
                senderId,
                receiverId,
                amountInPaise,
                idempotencyKey
            ]
        );

        const transferId = Number(transferResult.rows[0].id);
        const senderTransactionId = Number(senderTransaction.rows[0].id);
        const receiverTransactionId = Number(receiverTransaction.rows[0].id);

        // Sender debit ledger entry
        await client.query(
            `INSERT INTO wallet_ledger
             (wallet_id, transaction_id, entry_type,
              amount, balance_after, description)
             VALUES ($1, $2, 'debit', $3, $4, $5)`,
            [
                senderWallet.id,
                senderTransactionId,
                amountInPaise,
                newSenderBalance,
                `Transfer to user ${receiverId}`
            ]
        );

        // Receiver credit ledger entry
        await client.query(
            `INSERT INTO wallet_ledger
             (wallet_id, transaction_id, entry_type,
              amount, balance_after, description)
             VALUES ($1, $2, 'credit', $3, $4, $5)`,
            [
                receiverWallet.id,
                receiverTransactionId,
                amountInPaise,
                newReceiverBalance,
                `Transfer from user ${senderId}`
            ]
        );

        await client.query('COMMIT');
        inTransaction = false;

        // Security checks after successful transfer
        let riskFlags = [];

        try {
            riskFlags = await checkTransactionRisk(
                senderTransactionId,
                senderId,
                amountInPaise
            );

            await recordAudit(
                senderId,
                'MONEY_TRANSFER_SENT',
                'transfer',
                transferId
            );
        } catch (securityError) {
            console.error('Transfer security logging error:', securityError);
        }

        return res.status(201).json({
            message: 'Transfer completed successfully!',
            receipt: {
                transferId,
                senderId,
                receiverId,
                amount: amountInPaise / 100,
                currency: 'INR',
                status: 'completed',
                senderBalance: newSenderBalance / 100,
                receiverBalance: newReceiverBalance / 100,
                riskFlags,
                flagged: riskFlags.length > 0
            }
        });

    } catch (error) {
        if (inTransaction) {
            await client.query('ROLLBACK');
        }

        if (error.code === '23505') {
            return res.status(409).json({
                message: 'This idempotency key has already been used.'
            });
        }

        if (error.message === 'IDEMPOTENCY_CONFLICT') {
            return res.status(409).json({
                message: 'This idempotency key was already used for a different transfer.'
            });
        }

        if (error.message === 'RECEIVER_NOT_FOUND') {
            return res.status(404).json({
                message: 'Receiver not found.'
            });
        }

        if (error.message === 'WALLET_NOT_FOUND') {
            return res.status(404).json({
                message: 'Sender or receiver wallet not found.'
            });
        }

        if (error.message === 'INSUFFICIENT_BALANCE') {
            return res.status(400).json({
                message: 'Insufficient wallet balance.'
            });
        }

        if (error.message === 'BALANCE_LIMIT_EXCEEDED') {
            return res.status(400).json({
                message: 'Receiver wallet balance limit exceeded.'
            });
        }

        console.error('Transfer error:', error);

        return res.status(500).json({
            message: 'Unable to complete transfer.'
        });

    } finally {
        client.release();
    }
});


// VIEW TRANSFER HISTORY
router.get('/history', authenticateToken, async (req, res) => {
    try {
        const userId = Number(req.user.id);

        const result = await pool.query(
            `SELECT id, sender_id, receiver_id, amount, status, created_at
             FROM transfers
             WHERE sender_id = $1 OR receiver_id = $1
             ORDER BY created_at DESC, id DESC`,
            [userId]
        );

        const transfers = result.rows.map(transfer => ({
            ...transfer,
            id: Number(transfer.id),
            sender_id: Number(transfer.sender_id),
            receiver_id: Number(transfer.receiver_id),
            amount: Number(transfer.amount) / 100,
            direction: Number(transfer.sender_id) === userId
                ? 'sent'
                : 'received'
        }));

        return res.json({
            message: 'Transfer history fetched successfully!',
            count: transfers.length,
            transfers
        });

    } catch (error) {
        console.error('Transfer history error:', error);

        return res.status(500).json({
            message: 'Unable to fetch transfer history.'
        });
    }
});

module.exports = router;
