
const express = require('express');
const pool = require('../database-pg');
const authenticateToken = require('../middleware/authMiddleware');
const requireRole = require('../middleware/roleMiddleware');
const { recordAudit } = require('../utils/securityLogger');

const router = express.Router();

// All administrator routes require administrator access
router.use(authenticateToken, requireRole('administrator'));

// 1. VIEW ALL USERS
router.get('/users', async (req, res) => {
    try {
        const result = await pool.query(
            `SELECT id, name, email, role, created_at
             FROM users
             ORDER BY id DESC`
        );

        return res.json({
            message: 'Users fetched successfully!',
            count: result.rows.length,
            users: result.rows
        });

    } catch (error) {
        console.error('Fetch users error:', error);
        return res.status(500).json({
            message: 'Unable to fetch users'
        });
    }
});

// 2. CHANGE A USER'S ROLE
router.put('/users/:id/role', async (req, res) => {
    try {
        const userId = Number(req.params.id);
        const { role } = req.body;

        const allowedRoles = [
            'customer',
            'support_executive',
            'administrator'
        ];

        if (!Number.isInteger(userId) || userId <= 0) {
            return res.status(400).json({
                message: 'Invalid user ID'
            });
        }

        if (!allowedRoles.includes(role)) {
            return res.status(400).json({
                message: 'Invalid role'
            });
        }

        const result = await pool.query(
            `UPDATE users
             SET role = $1
             WHERE id = $2
             RETURNING id`,
            [role, userId]
        );

        if (result.rowCount === 0) {
            return res.status(404).json({
                message: 'User not found'
            });
        }

        await recordAudit(
            req.currentUser.id,
            'USER_ROLE_UPDATED',
            'user',
            userId
        );

        return res.json({
            message: 'User role updated successfully!'
        });

    } catch (error) {
        console.error('Update user role error:', error);
        return res.status(500).json({
            message: 'Unable to update user role'
        });
    }
});

// 3. VIEW FLAGGED TRANSACTIONS
router.get('/risk-flags', async (req, res) => {
    try {
        const result = await pool.query(
            `SELECT
                rf.id AS flag_id,
                rf.transaction_id,
                rf.rule_code,
                rf.severity,
                rf.review_status,
                rf.created_at,
                t.user_id,
                t.type,
                t.category,
                t.amount,
                u.name AS customer_name,
                u.email AS customer_email
             FROM risk_flags rf
             JOIN transactions t ON rf.transaction_id = t.id
             JOIN users u ON t.user_id = u.id
             ORDER BY rf.created_at DESC`
        );

        const flags = result.rows.map(flag => ({
            ...flag,
            flag_id: Number(flag.flag_id),
            transaction_id: Number(flag.transaction_id),
            user_id: Number(flag.user_id),
            amount: Number(flag.amount) / 100
        }));

        return res.json({
            message: 'Risk flags fetched successfully!',
            count: flags.length,
            flags
        });

    } catch (error) {
        console.error('Fetch risk flags error:', error);
        return res.status(500).json({
            message: 'Unable to fetch risk flags'
        });
    }
});

// 4. REVIEW A RISK FLAG
router.put('/risk-flags/:id/review', async (req, res) => {
    try {
        const flagId = Number(req.params.id);
        const { status } = req.body;

        if (!Number.isInteger(flagId) || flagId <= 0) {
            return res.status(400).json({
                message: 'Invalid risk flag ID'
            });
        }

        if (!['reviewed', 'cleared'].includes(status)) {
            return res.status(400).json({
                message: 'Status must be reviewed or cleared'
            });
        }

        const result = await pool.query(
            `UPDATE risk_flags
             SET review_status = $1
             WHERE id = $2
             RETURNING id`,
            [status, flagId]
        );

        if (result.rowCount === 0) {
            return res.status(404).json({
                message: 'Risk flag not found'
            });
        }

        await recordAudit(
            req.currentUser.id,
            'RISK_FLAG_REVIEWED',
            'risk_flag',
            flagId
        );

        return res.json({
            message: 'Risk flag review updated successfully!'
        });

    } catch (error) {
        console.error('Review risk flag error:', error);
        return res.status(500).json({
            message: 'Unable to review risk flag'
        });
    }
});

// 5. VIEW AUDIT LOGS
router.get('/audit-logs', async (req, res) => {
    try {
        const result = await pool.query(
            `SELECT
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
             LIMIT 200`
        );

        return res.json({
            message: 'Audit logs fetched successfully!',
            count: result.rows.length,
            logs: result.rows
        });

    } catch (error) {
        console.error('Fetch audit logs error:', error);
        return res.status(500).json({
            message: 'Unable to fetch audit logs'
        });
    }
});

// 6. PLATFORM METRICS
router.get('/metrics', async (req, res) => {
    try {
        const result = await pool.query(
            `SELECT
                (SELECT COUNT(*) FROM users) AS total_users,
                (SELECT COUNT(*) FROM transactions) AS total_transactions,
                (SELECT COUNT(*) FROM transfers) AS total_transfers,
                (SELECT COUNT(*) FROM risk_flags
                 WHERE review_status = 'pending') AS pending_risk_flags,
                (SELECT COALESCE(SUM(balance), 0) FROM wallets)
                    AS total_wallet_balance`
        );

        const metrics = result.rows[0];

        return res.json({
            message: 'Platform metrics fetched successfully!',
            metrics: {
                totalUsers: Number(metrics.total_users),
                totalTransactions: Number(metrics.total_transactions),
                totalTransfers: Number(metrics.total_transfers),
                pendingRiskFlags: Number(metrics.pending_risk_flags),
                totalWalletBalance:
                    Number(metrics.total_wallet_balance) / 100,
                currency: 'INR'
            }
        });

    } catch (error) {
        console.error('Fetch platform metrics error:', error);
        return res.status(500).json({
            message: 'Unable to fetch metrics'
        });
    }
});

module.exports = router;
