
const pool = require('../database-pg');

function requireRole(...allowedRoles) {
    return async (req, res, next) => {
        try {
            const result = await pool.query(
                `SELECT id, name, email, role
                 FROM users
                 WHERE id = $1`,
                [Number(req.user.id)]
            );

            const user = result.rows[0];

            if (!user) {
                return res.status(404).json({
                    message: 'User not found.'
                });
            }

            if (!allowedRoles.includes(user.role)) {
                return res.status(403).json({
                    message: 'Access denied.'
                });
            }

            req.currentUser = user;
            next();

        } catch (error) {
            console.error('Role middleware error:', error);
            return res.status(500).json({
                message: 'Server error while checking user role.'
            });
        }
    };
}

module.exports = requireRole;
