
const db = require('../database');

function requireRole(...allowedRoles) {
    return (req, res, next) => {
        try {
            const user = db.prepare(`
                SELECT id, name, email, role
                FROM users
                WHERE id = ?
            `).get(req.user.id);

            if (!user) {
                return res.status(401).json({
                    message: 'User not found'
                });
            }

            if (!allowedRoles.includes(user.role)) {
                return res.status(403).json({
                    message: 'Access denied. Insufficient permissions.'
                });
            }

            req.currentUser = user;
            next();

        } catch (error) {
            console.error('Role verification error:', error);
            res.status(500).json({
                message: 'Role verification failed'
            });
        }
    };
}

module.exports = requireRole;
