
const express = require('express');
const pool = require('../database-pg');
const authenticateToken = require('../middleware/authMiddleware');
const requireRole = require('../middleware/roleMiddleware');
const { recordAudit } = require('../utils/securityLogger');

const router = express.Router();

// 1. CUSTOMER: CREATE A SUPPORT CASE
router.post(
    '/cases',
    authenticateToken,
    requireRole('customer'),
    async (req, res) => {
        try {
            const { subject, description, priority = 'medium' } = req.body;

            if (
                typeof subject !== 'string' ||
                !subject.trim() ||
                typeof description !== 'string' ||
                !description.trim()
            ) {
                return res.status(400).json({
                    message: 'Subject and description are required'
                });
            }

            if (!['low', 'medium', 'high'].includes(priority)) {
                return res.status(400).json({
                    message: 'Priority must be low, medium, or high'
                });
            }

            const result = await pool.query(
                `INSERT INTO support_cases
                 (customer_id, subject, description, priority)
                 VALUES ($1, $2, $3, $4)
                 RETURNING id, status`,
                [
                    req.currentUser.id,
                    subject.trim(),
                    description.trim(),
                    priority
                ]
            );

            const newCase = result.rows[0];

            await recordAudit(
                req.currentUser.id,
                'SUPPORT_CASE_CREATED',
                'support_case',
                newCase.id
            );

            return res.status(201).json({
                message: 'Support case created successfully!',
                caseId: Number(newCase.id),
                status: newCase.status
            });

        } catch (error) {
            console.error('Create support case error:', error);
            return res.status(500).json({
                message: 'Unable to create support case'
            });
        }
    }
);

// 2. CUSTOMER: VIEW THEIR OWN CASES
router.get(
    '/cases/mine',
    authenticateToken,
    requireRole('customer'),
    async (req, res) => {
        try {
            const result = await pool.query(
                `SELECT
                    id,
                    subject,
                    description,
                    priority,
                    status,
                    assigned_to,
                    created_at,
                    updated_at
                 FROM support_cases
                 WHERE customer_id = $1
                 ORDER BY created_at DESC`,
                [req.currentUser.id]
            );

            return res.json({
                message: 'Your support cases fetched successfully!',
                count: result.rows.length,
                cases: result.rows
            });

        } catch (error) {
            console.error('Fetch customer cases error:', error);
            return res.status(500).json({
                message: 'Unable to fetch your support cases'
            });
        }
    }
);

// 3. SUPPORT EXECUTIVE: VIEW CUSTOMERS
router.get(
    '/customers',
    authenticateToken,
    requireRole('support_executive'),
    async (req, res) => {
        try {
            const result = await pool.query(
                `SELECT id, name, email, created_at
                 FROM users
                 WHERE role = 'customer'
                 ORDER BY id DESC`
            );

            await recordAudit(
                req.currentUser.id,
                'CUSTOMER_LIST_VIEWED',
                'user',
                null
            );

            return res.json({
                message: 'Customers fetched successfully!',
                count: result.rows.length,
                customers: result.rows
            });

        } catch (error) {
            console.error('Fetch customers error:', error);
            return res.status(500).json({
                message: 'Unable to fetch customers'
            });
        }
    }
);

// 4. SUPPORT EXECUTIVE: VIEW TRANSACTION REFERENCES
router.get(
    '/transactions',
    authenticateToken,
    requireRole('support_executive'),
    async (req, res) => {
        try {
            const result = await pool.query(
                `SELECT
                    t.id,
                    t.user_id,
                    u.name AS customer_name,
                    t.type,
                    t.category,
                    t.amount,
                    t.description,
                    t.created_at,
                    t.reversal_of
                 FROM transactions t
                 JOIN users u ON t.user_id = u.id
                 ORDER BY t.created_at DESC
                 LIMIT 200`
            );

            const transactions = result.rows.map(transaction => ({
                ...transaction,
                id: Number(transaction.id),
                user_id: Number(transaction.user_id),
                amount: Number(transaction.amount) / 100
            }));

            await recordAudit(
                req.currentUser.id,
                'TRANSACTION_LIST_VIEWED',
                'transaction',
                null
            );

            return res.json({
                message: 'Transaction references fetched successfully!',
                count: transactions.length,
                transactions
            });

        } catch (error) {
            console.error('Fetch transactions error:', error);
            return res.status(500).json({
                message: 'Unable to fetch transactions'
            });
        }
    }
);

// 5. SUPPORT EXECUTIVE: VIEW ONE TRANSACTION REFERENCE
router.get(
    '/transactions/:id',
    authenticateToken,
    requireRole('support_executive'),
    async (req, res) => {
        try {
            const transactionId = Number(req.params.id);

            if (!Number.isInteger(transactionId) || transactionId <= 0) {
                return res.status(400).json({
                    message: 'Invalid transaction ID'
                });
            }

            const result = await pool.query(
                `SELECT
                    t.id,
                    t.user_id,
                    u.name AS customer_name,
                    u.email AS customer_email,
                    t.type,
                    t.category,
                    t.amount,
                    t.description,
                    t.created_at,
                    t.reversal_of
                 FROM transactions t
                 JOIN users u ON t.user_id = u.id
                 WHERE t.id = $1`,
                [transactionId]
            );

            const transaction = result.rows[0];

            if (!transaction) {
                return res.status(404).json({
                    message: 'Transaction not found'
                });
            }

            transaction.id = Number(transaction.id);
            transaction.user_id = Number(transaction.user_id);
            transaction.amount = Number(transaction.amount) / 100;

            await recordAudit(
                req.currentUser.id,
                'TRANSACTION_REFERENCE_VIEWED',
                'transaction',
                transaction.id
            );

            return res.json({
                message: 'Transaction reference fetched successfully!',
                transaction
            });

        } catch (error) {
            console.error('Fetch transaction reference error:', error);
            return res.status(500).json({
                message: 'Unable to fetch transaction'
            });
        }
    }
);

// 6. SUPPORT EXECUTIVE: VIEW ALL SUPPORT CASES
router.get(
    '/cases',
    authenticateToken,
    requireRole('support_executive'),
    async (req, res) => {
        try {
            const result = await pool.query(
                `SELECT
                    sc.*,
                    u.name AS customer_name,
                    u.email AS customer_email,
                    s.name AS assigned_support_name
                 FROM support_cases sc
                 JOIN users u ON sc.customer_id = u.id
                 LEFT JOIN users s ON sc.assigned_to = s.id
                 ORDER BY
                    CASE sc.priority
                        WHEN 'high' THEN 1
                        WHEN 'medium' THEN 2
                        ELSE 3
                    END,
                    sc.created_at DESC`
            );

            await recordAudit(
                req.currentUser.id,
                'SUPPORT_CASE_LIST_VIEWED',
                'support_case',
                null
            );

            return res.json({
                message: 'Support cases fetched successfully!',
                count: result.rows.length,
                cases: result.rows
            });

        } catch (error) {
            console.error('Fetch support cases error:', error);
            return res.status(500).json({
                message: 'Unable to fetch support cases'
            });
        }
    }
);

// 7. SUPPORT EXECUTIVE: VIEW ONE SUPPORT CASE
router.get(
    '/cases/:id',
    authenticateToken,
    requireRole('support_executive'),
    async (req, res) => {
        try {
            const caseId = Number(req.params.id);

            if (!Number.isInteger(caseId) || caseId <= 0) {
                return res.status(400).json({
                    message: 'Invalid support case ID'
                });
            }

            const result = await pool.query(
                `SELECT
                    sc.*,
                    u.name AS customer_name,
                    u.email AS customer_email,
                    s.name AS assigned_support_name
                 FROM support_cases sc
                 JOIN users u ON sc.customer_id = u.id
                 LEFT JOIN users s ON sc.assigned_to = s.id
                 WHERE sc.id = $1`,
                [caseId]
            );

            const caseDetails = result.rows[0];

            if (!caseDetails) {
                return res.status(404).json({
                    message: 'Support case not found'
                });
            }

            await recordAudit(
                req.currentUser.id,
                'SUPPORT_CASE_VIEWED',
                'support_case',
                caseId
            );

            return res.json({
                message: 'Support case fetched successfully!',
                supportCase: caseDetails
            });

        } catch (error) {
            console.error('Fetch support case error:', error);
            return res.status(500).json({
                message: 'Unable to fetch support case'
            });
        }
    }
);

// 8. SUPPORT EXECUTIVE: UPDATE CASE STATUS
router.put(
    '/cases/:id/status',
    authenticateToken,
    requireRole('support_executive'),
    async (req, res) => {
        try {
            const caseId = Number(req.params.id);
            const { status } = req.body;

            const allowedStatuses = [
                'open',
                'in_progress',
                'resolved',
                'closed'
            ];

            if (!Number.isInteger(caseId) || caseId <= 0) {
                return res.status(400).json({
                    message: 'Invalid support case ID'
                });
            }

            if (!allowedStatuses.includes(status)) {
                return res.status(400).json({
                    message: 'Invalid status'
                });
            }

            const result = await pool.query(
                `UPDATE support_cases
                 SET status = $1,
                     assigned_to = $2,
                     updated_at = CURRENT_TIMESTAMP
                 WHERE id = $3
                 RETURNING id`,
                [status, req.currentUser.id, caseId]
            );

            if (result.rowCount === 0) {
                return res.status(404).json({
                    message: 'Support case not found'
                });
            }

            await recordAudit(
                req.currentUser.id,
                'SUPPORT_CASE_STATUS_UPDATED',
                'support_case',
                caseId
            );

            return res.json({
                message: 'Support case status updated successfully!',
                caseId,
                status,
                assignedTo: req.currentUser.id
            });

        } catch (error) {
            console.error('Update support case error:', error);
            return res.status(500).json({
                message: 'Unable to update support case'
            });
        }
    }
);

module.exports = router;
