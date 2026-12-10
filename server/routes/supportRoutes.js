
const express = require('express');
const db = require('../database');
const authenticateToken = require('../middleware/authMiddleware');
const requireRole = require('../middleware/roleMiddleware');
const { recordAudit } = require('../utils/securityLogger');

const router = express.Router();

// --------------------------------------------------
// 1. CUSTOMER: CREATE A SUPPORT CASE
// POST /api/support/cases
// --------------------------------------------------
router.post(
    '/cases',
    authenticateToken,
    requireRole('customer'),
    (req, res) => {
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

            const result = db.prepare(`
                INSERT INTO support_cases
                (customer_id, subject, description, priority)
                VALUES (?, ?, ?, ?)
            `).run(
                req.currentUser.id,
                subject.trim(),
                description.trim(),
                priority
            );

            recordAudit(
                req.currentUser.id,
                'SUPPORT_CASE_CREATED',
                'support_case',
                result.lastInsertRowid
            );

            res.status(201).json({
                message: 'Support case created successfully!',
                caseId: result.lastInsertRowid,
                status: 'open'
            });

        } catch (error) {
            console.error(error);
            res.status(500).json({
                message: 'Unable to create support case'
            });
        }
    }
);

// --------------------------------------------------
// 2. CUSTOMER: VIEW THEIR OWN CASES
// GET /api/support/cases/mine
// --------------------------------------------------
router.get(
    '/cases/mine',
    authenticateToken,
    requireRole('customer'),
    (req, res) => {
        try {
            const cases = db.prepare(`
                SELECT
                    id,
                    subject,
                    description,
                    priority,
                    status,
                    assigned_to,
                    created_at,
                    updated_at
                FROM support_cases
                WHERE customer_id = ?
                ORDER BY created_at DESC
            `).all(req.currentUser.id);

            res.json({
                message: 'Your support cases fetched successfully!',
                count: cases.length,
                cases
            });

        } catch (error) {
            console.error(error);
            res.status(500).json({
                message: 'Unable to fetch your support cases'
            });
        }
    }
);

// --------------------------------------------------
// SUPPORT EXECUTIVE ROUTES
// --------------------------------------------------

// 3. View customers
router.get(
    '/customers',
    authenticateToken,
    requireRole('support_executive'),
    (req, res) => {
        try {
            const customers = db.prepare(`
                SELECT id, name, email, created_at
                FROM users
                WHERE role = 'customer'
                ORDER BY id DESC
            `).all();

            recordAudit(
                req.currentUser.id,
                'CUSTOMER_LIST_VIEWED',
                'user',
                null
            );

            res.json({
                message: 'Customers fetched successfully!',
                count: customers.length,
                customers
            });

        } catch (error) {
            console.error(error);
            res.status(500).json({
                message: 'Unable to fetch customers'
            });
        }
    }
);

// 4. View transaction references
router.get(
    '/transactions',
    authenticateToken,
    requireRole('support_executive'),
    (req, res) => {
        try {
            const transactions = db.prepare(`
                SELECT
                    t.id,
                    t.user_id,
                    u.name AS customer_name,
                    t.type,
                    t.category,
                    t.amount / 100.0 AS amount,
                    t.description,
                    t.created_at,
                    t.reversal_of
                FROM transactions t
                JOIN users u ON t.user_id = u.id
                ORDER BY t.created_at DESC
                LIMIT 200
            `).all();

            recordAudit(
                req.currentUser.id,
                'TRANSACTION_LIST_VIEWED',
                'transaction',
                null
            );

            res.json({
                message: 'Transaction references fetched successfully!',
                count: transactions.length,
                transactions
            });

        } catch (error) {
            console.error(error);
            res.status(500).json({
                message: 'Unable to fetch transactions'
            });
        }
    }
);

// 5. View one transaction reference
router.get(
    '/transactions/:id',
    authenticateToken,
    requireRole('support_executive'),
    (req, res) => {
        try {
            const transaction = db.prepare(`
                SELECT
                    t.id,
                    t.user_id,
                    u.name AS customer_name,
                    u.email AS customer_email,
                    t.type,
                    t.category,
                    t.amount / 100.0 AS amount,
                    t.description,
                    t.created_at,
                    t.reversal_of
                FROM transactions t
                JOIN users u ON t.user_id = u.id
                WHERE t.id = ?
            `).get(req.params.id);

            if (!transaction) {
                return res.status(404).json({
                    message: 'Transaction not found'
                });
            }

            recordAudit(
                req.currentUser.id,
                'TRANSACTION_REFERENCE_VIEWED',
                'transaction',
                transaction.id
            );

            res.json({
                message: 'Transaction reference fetched successfully!',
                transaction
            });

        } catch (error) {
            console.error(error);
            res.status(500).json({
                message: 'Unable to fetch transaction'
            });
        }
    }
);

// 6. Support executive: View all support cases
// GET /api/support/cases
router.get(
    '/cases',
    authenticateToken,
    requireRole('support_executive'),
    (req, res) => {
        try {
            const cases = db.prepare(`
                SELECT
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
                    sc.created_at DESC
            `).all();

            recordAudit(
                req.currentUser.id,
                'SUPPORT_CASE_LIST_VIEWED',
                'support_case',
                null
            );

            res.json({
                message: 'Support cases fetched successfully!',
                count: cases.length,
                cases
            });

        } catch (error) {
            console.error(error);
            res.status(500).json({
                message: 'Unable to fetch support cases'
            });
        }
    }
);

// 7. Support executive: View one support case
// GET /api/support/cases/:id
router.get(
    '/cases/:id',
    authenticateToken,
    requireRole('support_executive'),
    (req, res) => {
        try {
            const caseDetails = db.prepare(`
                SELECT
                    sc.*,
                    u.name AS customer_name,
                    u.email AS customer_email,
                    s.name AS assigned_support_name
                FROM support_cases sc
                JOIN users u ON sc.customer_id = u.id
                LEFT JOIN users s ON sc.assigned_to = s.id
                WHERE sc.id = ?
            `).get(req.params.id);

            if (!caseDetails) {
                return res.status(404).json({
                    message: 'Support case not found'
                });
            }

            recordAudit(
                req.currentUser.id,
                'SUPPORT_CASE_VIEWED',
                'support_case',
                caseDetails.id
            );

            res.json({
                message: 'Support case fetched successfully!',
                supportCase: caseDetails
            });

        } catch (error) {
            console.error(error);
            res.status(500).json({
                message: 'Unable to fetch support case'
            });
        }
    }
);

// 8. Support executive: Update case status
// PUT /api/support/cases/:id/status
router.put(
    '/cases/:id/status',
    authenticateToken,
    requireRole('support_executive'),
    (req, res) => {
        try {
            const { status } = req.body;

            const allowedStatuses = [
                'open',
                'in_progress',
                'resolved',
                'closed'
            ];

            if (!allowedStatuses.includes(status)) {
                return res.status(400).json({
                    message: 'Invalid status'
                });
            }

            const existingCase = db.prepare(`
                SELECT id
                FROM support_cases
                WHERE id = ?
            `).get(req.params.id);

            if (!existingCase) {
                return res.status(404).json({
                    message: 'Support case not found'
                });
            }

            db.prepare(`
                UPDATE support_cases
                SET
                    status = ?,
                    assigned_to = ?,
                    updated_at = CURRENT_TIMESTAMP
                WHERE id = ?
            `).run(
                status,
                req.currentUser.id,
                req.params.id
            );

            recordAudit(
                req.currentUser.id,
                'SUPPORT_CASE_STATUS_UPDATED',
                'support_case',
                req.params.id
            );

            res.json({
                message: 'Support case status updated successfully!',
                caseId: Number(req.params.id),
                status,
                assignedTo: req.currentUser.id
            });

        } catch (error) {
            console.error(error);
            res.status(500).json({
                message: 'Unable to update support case'
            });
        }
    }
);

module.exports = router;
