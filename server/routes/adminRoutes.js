
const express = require('express');
const db = require('../database');
const authenticateToken = require('../middleware/authMiddleware');
const requireRole = require('../middleware/roleMiddleware');
const { recordAudit } = require('../utils/securityLogger');

const router = express.Router();

// All administrator routes require administrator access
router.use(authenticateToken, requireRole('administrator'));

// 1. View all users
router.get('/users', (req, res) => {
    try {
        const users = db.prepare(`
            SELECT id, name, email, role, created_at
            FROM users
            ORDER BY id DESC
        `).all();

        res.json({
            message: 'Users fetched successfully!',
            count: users.length,
            users
        });
    } catch (error) {
        console.error(error);
        res.status(500).json({ message: 'Unable to fetch users' });
    }
});

// 2. Change a user's role
router.put('/users/:id/role', (req, res) => {
    try {
        const { role } = req.body;
        const allowedRoles = ['customer', 'support_executive', 'administrator'];

        if (!allowedRoles.includes(role)) {
            return res.status(400).json({
                message: 'Invalid role'
            });
        }

        const result = db.prepare(`
            UPDATE users SET role = ? WHERE id = ?
        `).run(role, req.params.id);

        if (!result.changes) {
            return res.status(404).json({
                message: 'User not found'
            });
        }

        recordAudit(
            req.currentUser.id,
            'USER_ROLE_UPDATED',
            'user',
            Number(req.params.id)
        );

        res.json({ message: 'User role updated successfully!' });

    } catch (error) {
        console.error(error);
        res.status(500).json({ message: 'Unable to update user role' });
    }
});

// 3. View flagged transactions
router.get('/risk-flags', (req, res) => {
    try {
        const flags = db.prepare(`
            SELECT
                rf.id AS flag_id,
                rf.transaction_id,
                rf.rule_code,
                rf.severity,
                rf.review_status,
                rf.created_at,
                t.user_id,
                t.type,
                t.category,
                t.amount / 100.0 AS amount,
                u.name AS customer_name,
                u.email AS customer_email
            FROM risk_flags rf
            JOIN transactions t ON rf.transaction_id = t.id
            JOIN users u ON t.user_id = u.id
            ORDER BY rf.created_at DESC
        `).all();

        res.json({
            message: 'Risk flags fetched successfully!',
            count: flags.length,
            flags
        });
    } catch (error) {
        console.error(error);
        res.status(500).json({ message: 'Unable to fetch risk flags' });
    }
});

// 4. Review a risk flag
router.put('/risk-flags/:id/review', (req, res) => {
    try {
        const { status } = req.body;

        if (!['reviewed', 'cleared'].includes(status)) {
            return res.status(400).json({
                message: 'Status must be reviewed or cleared'
            });
        }

        const result = db.prepare(`
            UPDATE risk_flags
            SET review_status = ?
            WHERE id = ?
        `).run(status, req.params.id);

        if (!result.changes) {
            return res.status(404).json({
                message: 'Risk flag not found'
            });
        }

        recordAudit(
            req.currentUser.id,
            'RISK_FLAG_REVIEWED',
            'risk_flag',
            Number(req.params.id)
        );

        res.json({ message: 'Risk flag review updated successfully!' });

    } catch (error) {
        console.error(error);
        res.status(500).json({ message: 'Unable to review risk flag' });
    }
});

// 5. View audit logs
router.get('/audit-logs', (req, res) => {
    try {
        const logs = db.prepare(`
            SELECT
                a.id,
                a.actor_id,
                u.name AS actor_name,
                a.action,
                a.entity_type,
                a.entity_id,
                a.timestamp,
                a.outcome
            FROM audit_events a
            LEFT JOIN users u ON a.actor_id = u.id
            ORDER BY a.timestamp DESC
            LIMIT 200
        `).all();

        res.json({
            message: 'Audit logs fetched successfully!',
            count: logs.length,
            logs
        });
    } catch (error) {
        console.error(error);
        res.status(500).json({ message: 'Unable to fetch audit logs' });
    }
});

// 6. Platform metrics
router.get('/metrics', (req, res) => {
    try {
        const users = db.prepare(`
            SELECT COUNT(*) AS total FROM users
        `).get().total;

        const transactions = db.prepare(`
            SELECT COUNT(*) AS total FROM transactions
        `).get().total;

        const transfers = db.prepare(`
            SELECT COUNT(*) AS total FROM transfers
        `).get().total;

        const flagged = db.prepare(`
            SELECT COUNT(*) AS total
            FROM risk_flags
            WHERE review_status = 'pending'
        `).get().total;

        const walletFunds = db.prepare(`
            SELECT COALESCE(SUM(balance), 0) AS total
            FROM wallets
        `).get().total / 100;

        res.json({
            message: 'Platform metrics fetched successfully!',
            metrics: {
                totalUsers: users,
                totalTransactions: transactions,
                totalTransfers: transfers,
                pendingRiskFlags: flagged,
                totalWalletBalance: walletFunds,
                currency: 'INR'
            }
        });
    } catch (error) {
        console.error(error);
        res.status(500).json({ message: 'Unable to fetch metrics' });
    }
});

module.exports = router;
