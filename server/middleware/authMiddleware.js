const jwt = require('jsonwebtoken');

// Authentication Middleware
const authenticateToken = (req, res, next) => {
    try {
        const authHeader = req.headers['authorization'];

        // Check whether token exists
        const token = authHeader && authHeader.split(' ')[1];

        if (!token) {
            return res.status(401).json({
                message: 'Access denied. No token provided.'
            });
        }

        // Verify JWT token
        jwt.verify(
            token,
            process.env.JWT_SECRET || 'fintrack_secret_key',
            (err, user) => {
                if (err) {
                    return res.status(403).json({
                        message: 'Invalid or expired token'
                    });
                }

                req.user = user;
                next();
            }
        );

    } catch (error) {
        console.error('Authentication error:', error);

        res.status(500).json({
            message: 'Authentication failed'
        });
    }
};

module.exports = authenticateToken;