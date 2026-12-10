
const express = require('express');
const router = express.Router();
const db = require('../database');
const authenticateToken = require('../middleware/authMiddleware');

const {
    checkTransactionRisk,
    recordAudit
} = require('../utils/securityLogger');

// SEND MONEY
router.post('/send', authenticateToken, (req, res) => {
    try {
        const { receiver_id, amount } = req.body;
        const senderId = req.user.id;
        const receiverId = Number(receiver_id);
        const idempotencyKey = req.get('Idempotency-Key');

        // Validate receiver
        if (
            !Number.isSafeInteger(receiverId) ||
            receiverId <= 0
        ) {
            return res.status(400).json({
                message: 'Please provide a valid receiver ID.'
            });
        }

        // Validate amount in rupees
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

        // Validate idempotency key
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

        const executeTransfer = db.transaction(() => {

            // Check whether this request was already processed
            const existing = db.prepare(`
                SELECT *
                FROM transfers
                WHERE idempotency_key = ?
            `).get(idempotencyKey);

            if (existing) {
                if (
                    existing.sender_id !== senderId ||
                    existing.receiver_id !== receiverId ||
                    existing.amount !== amountInPaise
                ) {
                    throw new Error('IDEMPOTENCY_CONFLICT');
                }

                return {
                    duplicate: true,
                    transfer: existing
                };
            }

            // Check receiver exists
            const receiver = db.prepare(`
                SELECT id FROM users WHERE id = ?
            `).get(receiverId);

            if (!receiver) {
                throw new Error('RECEIVER_NOT_FOUND');
            }

            // Get both wallets
            const senderWallet = db.prepare(`
                SELECT id, balance
                FROM wallets
                WHERE user_id = ?
            `).get(senderId);

            const receiverWallet = db.prepare(`
                SELECT id, balance
                FROM wallets
                WHERE user_id = ?
            `).get(receiverId);

            if (!senderWallet || !receiverWallet) {
                throw new Error('WALLET_NOT_FOUND');
            }

            const newReceiverBalance =
                receiverWallet.balance + amountInPaise;

            if (!Number.isSafeInteger(newReceiverBalance)) {
                throw new Error('BALANCE_LIMIT_EXCEEDED');
            }

            // Debit sender
            const debit = db.prepare(`
                UPDATE wallets
                SET balance = balance - ?
                WHERE id = ? AND balance >= ?
            `).run(
                amountInPaise,
                senderWallet.id,
                amountInPaise
            );

            if (debit.changes !== 1) {
                throw new Error('INSUFFICIENT_BALANCE');
            }

            const senderBalanceAfter =
                senderWallet.balance - amountInPaise;

            // Credit receiver
            db.prepare(`
                UPDATE wallets
                SET balance = balance + ?
                WHERE id = ?
            `).run(amountInPaise, receiverWallet.id);

            // Create sender expense transaction
            const senderTransaction = db.prepare(`
                INSERT INTO transactions
                (user_id, type, category, amount, description)
                VALUES (?, 'Expense', 'Money Transfer', ?, ?)
            `).run(
                senderId,
                amountInPaise,
                `Transfer to user ${receiverId}`
            );

            // Create receiver income transaction
            const receiverTransaction = db.prepare(`
                INSERT INTO transactions
                (user_id, type, category, amount, description)
                VALUES (?, 'Income', 'Money Transfer', ?, ?)
            `).run(
                receiverId,
                amountInPaise,
                `Transfer from user ${senderId}`
            );

            // Create transfer record
            const transferResult = db.prepare(`
                INSERT INTO transfers
                (sender_id, receiver_id, amount, status, idempotency_key)
                VALUES (?, ?, ?, 'completed', ?)
            `).run(
                senderId,
                receiverId,
                amountInPaise,
                idempotencyKey
            );

            const transferId = transferResult.lastInsertRowid;

            // Create sender debit ledger entry
            db.prepare(`
                INSERT INTO wallet_ledger
                (wallet_id, transaction_id, entry_type,
                 amount, balance_after, description)
                VALUES (?, ?, 'debit', ?, ?, ?)
            `).run(
                senderWallet.id,
                senderTransaction.lastInsertRowid,
                amountInPaise,
                senderBalanceAfter,
                `Transfer to user ${receiverId}`
            );

            // Create receiver credit ledger entry
            db.prepare(`
                INSERT INTO wallet_ledger
                (wallet_id, transaction_id, entry_type,
                 amount, balance_after, description)
                VALUES (?, ?, 'credit', ?, ?, ?)
            `).run(
                receiverWallet.id,
                receiverTransaction.lastInsertRowid,
                amountInPaise,
                newReceiverBalance,
                `Transfer from user ${senderId}`
            );

            return {
                duplicate: false,
                transfer: {
                    id: transferId,
                    sender_id: senderId,
                    receiver_id: receiverId,
                    amount: amountInPaise,
                    status: 'completed'
                },
                senderBalance: senderBalanceAfter,
                receiverBalance: newReceiverBalance,
                senderTransactionId: senderTransaction.lastInsertRowid
            };
        });

        const result = executeTransfer();

        // Do not repeat security events for duplicate requests
        if (result.duplicate) {
            return res.status(200).json({
                message: 'Transfer was already processed.',
                duplicate: true,
                transferId: result.transfer.id,
                amount: result.transfer.amount / 100,
                status: result.transfer.status
            });
        }

        // Security checks after successful transfer
        let riskFlags = [];

        try {
            riskFlags = checkTransactionRisk(
                result.senderTransactionId,
                senderId,
                amountInPaise
            );

            recordAudit(
                senderId,
                'MONEY_TRANSFER_SENT',
                'transfer',
                result.transfer.id
            );

        } catch (securityError) {
            console.error('Transfer security logging error:', securityError);
        }

        res.status(201).json({
            message: 'Transfer completed successfully!',
            receipt: {
                transferId: result.transfer.id,
                senderId: senderId,
                receiverId: receiverId,
                amount: amountInPaise / 100,
                currency: 'INR',
                status: 'completed',
                senderBalance: result.senderBalance / 100,
                receiverBalance: result.receiverBalance / 100,
                riskFlags,
                flagged: riskFlags.length > 0
            }
        });

    } catch (error) {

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

        res.status(500).json({
            message: 'Unable to complete transfer.'
        });
    }
});


// VIEW TRANSFER HISTORY
router.get('/history', authenticateToken, (req, res) => {
    try {
        const transfers = db.prepare(`
            SELECT
                id,
                sender_id,
                receiver_id,
                amount,
                status,
                created_at
            FROM transfers
            WHERE sender_id = ? OR receiver_id = ?
            ORDER BY created_at DESC, id DESC
        `).all(req.user.id, req.user.id);

        res.json({
            message: 'Transfer history fetched successfully!',
            count: transfers.length,
            transfers: transfers.map(transfer => ({
                ...transfer,
                amount: transfer.amount / 100,
                direction: transfer.sender_id === req.user.id
                    ? 'sent'
                    : 'received'
            }))
        });

    } catch (error) {
        console.error('Transfer history error:', error);

        res.status(500).json({
            message: 'Unable to fetch transfer history.'
        });
    }
});

module.exports = router;
