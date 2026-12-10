
const express = require('express');
const db = require('../database');
const authenticateToken = require('../middleware/authMiddleware');

const router = express.Router();

// Calculate existing expenses for a category and month
function getExistingSpending(userId, category, month) {
    const result = db.prepare(`
        SELECT COALESCE(SUM(amount), 0) AS total
        FROM transactions
        WHERE user_id = ?
        AND type = 'Expense'
        AND category = ?
        AND strftime('%Y-%m', created_at, 'localtime') = ?
    `).get(userId, category, month);

    return result.total;
}

// Format budget details and generate alerts
function formatBudget(budget) {
    const limit = budget.limit_minor_units / 100;
    const spent = budget.spent_minor_units / 100;
    const remaining = limit - spent;
    const percentage = limit > 0
        ? Math.round((spent / limit) * 100)
        : 0;

    let alert = 'Within budget';

    if (percentage >= 100) {
        alert = 'Budget exceeded';
    } else if (percentage >= 80) {
        alert = 'Warning: 80% of budget used';
    }

    return {
        id: budget.id,
        month: budget.month,
        category: budget.category,
        budget_limit: limit,
        spent: spent,
        remaining: remaining,
        percentage_used: percentage,
        alert: alert
    };
}

// Add a new budget
router.post('/add', authenticateToken, (req, res) => {
    try {
        const { month, category, limit } = req.body;

        if (!month || !category || limit === undefined) {
            return res.status(400).json({
                message: 'Month, category and limit are required'
            });
        }

        if (typeof category !== 'string' || !category.trim()) {
            return res.status(400).json({
                message: 'Category must be a valid non-empty string'
            });
        }

        if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
            return res.status(400).json({
                message: 'Month must be in YYYY-MM format'
            });
        }

        const limitInPaise = Math.round(Number(limit) * 100);

        if (!Number.isSafeInteger(limitInPaise) || limitInPaise <= 0) {
            return res.status(400).json({
                message: 'Budget limit must be a valid positive amount'
            });
        }

        // Include expenses recorded before budget creation
        const existingSpending = getExistingSpending(
            req.user.id,
            category.trim(),
            month
        );

        const result = db.prepare(`
            INSERT INTO budgets
            (user_id, month, category, limit_minor_units, spent_minor_units)
            VALUES (?, ?, ?, ?, ?)
        `).run(
            req.user.id,
            month,
            category.trim(),
            limitInPaise,
            existingSpending
        );

        const budget = db.prepare(`
            SELECT * FROM budgets WHERE id = ?
        `).get(result.lastInsertRowid);

        res.status(201).json({
            message: 'Budget created successfully!',
            budget: formatBudget(budget)
        });

    } catch (error) {
        if (error.code === 'SQLITE_CONSTRAINT_UNIQUE') {
            return res.status(409).json({
                message: 'A budget already exists for this category and month'
            });
        }

        console.error('Add budget error:', error);
        res.status(500).json({
            message: 'Something went wrong while creating the budget'
        });
    }
});

// View all budgets for the logged-in user
router.get('/all', authenticateToken, (req, res) => {
    try {
        const budgets = db.prepare(`
            SELECT *
            FROM budgets
            WHERE user_id = ?
            ORDER BY month DESC, category ASC
        `).all(req.user.id);

        res.status(200).json({
            message: 'Budgets fetched successfully!',
            count: budgets.length,
            budgets: budgets.map(formatBudget)
        });

    } catch (error) {
        console.error('Fetch budgets error:', error);
        res.status(500).json({
            message: 'Something went wrong while fetching budgets'
        });
    }
});

// Update a budget
router.put('/update/:id', authenticateToken, (req, res) => {
    try {
        const { month, category, limit } = req.body;

        if (!month || !category || limit === undefined) {
            return res.status(400).json({
                message: 'Month, category and limit are required'
            });
        }

        if (typeof category !== 'string' || !category.trim()) {
            return res.status(400).json({
                message: 'Category must be a valid non-empty string'
            });
        }

        if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
            return res.status(400).json({
                message: 'Month must be in YYYY-MM format'
            });
        }

        const limitInPaise = Math.round(Number(limit) * 100);

        if (!Number.isSafeInteger(limitInPaise) || limitInPaise <= 0) {
            return res.status(400).json({
                message: 'Budget limit must be a valid positive amount'
            });
        }

        const existingBudget = db.prepare(`
            SELECT id
            FROM budgets
            WHERE id = ? AND user_id = ?
        `).get(req.params.id, req.user.id);

        if (!existingBudget) {
            return res.status(404).json({
                message: 'Budget not found'
            });
        }

        // Recalculate spending for the updated month and category
        const existingSpending = getExistingSpending(
            req.user.id,
            category.trim(),
            month
        );

        db.prepare(`
            UPDATE budgets
            SET month = ?,
                category = ?,
                limit_minor_units = ?,
                spent_minor_units = ?
            WHERE id = ? AND user_id = ?
        `).run(
            month,
            category.trim(),
            limitInPaise,
            existingSpending,
            req.params.id,
            req.user.id
        );

        const updatedBudget = db.prepare(`
            SELECT * FROM budgets WHERE id = ?
        `).get(req.params.id);

        res.status(200).json({
            message: 'Budget updated successfully!',
            budget: formatBudget(updatedBudget)
        });

    } catch (error) {
        if (error.code === 'SQLITE_CONSTRAINT_UNIQUE') {
            return res.status(409).json({
                message: 'A budget already exists for this category and month'
            });
        }

        console.error('Update budget error:', error);
        res.status(500).json({
            message: 'Something went wrong while updating the budget'
        });
    }
});

// Delete a budget
router.delete('/delete/:id', authenticateToken, (req, res) => {
    try {
        const result = db.prepare(`
            DELETE FROM budgets
            WHERE id = ? AND user_id = ?
        `).run(req.params.id, req.user.id);

        if (result.changes === 0) {
            return res.status(404).json({
                message: 'Budget not found'
            });
        }

        res.status(200).json({
            message: 'Budget deleted successfully!'
        });

    } catch (error) {
        console.error('Delete budget error:', error);
        res.status(500).json({
            message: 'Something went wrong while deleting the budget'
        });
    }
});

module.exports = router;