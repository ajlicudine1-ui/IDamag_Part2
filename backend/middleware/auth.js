
const jwt = require("jsonwebtoken");
const UserModule = require("../models/User");

const User = UserModule.default || UserModule;

const VALID_ROLES = ["Admin", "Staff", "RAED"];

// Generate authentication token
function generateToken(user) {
    if (!process.env.JWT_SECRET) {
        throw new Error("JWT_SECRET is not configured.");
    }

    return jwt.sign(
        {},
        process.env.JWT_SECRET,
        {
            subject: String(user.id),
            algorithm: "HS256",
            expiresIn: process.env.JWT_EXPIRES_IN || "8h",
            issuer: "idamag",
            audience: "idamag-api"
        }
    );
}

// Verify authentication token
async function requireAuth(req, res, next) {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith("Bearer ")) {
        return res.status(401).json({
            message: "Authentication required."
        });
    }

    const token = authHeader.slice(7).trim();

    if (!process.env.JWT_SECRET) {
        return res.status(500).json({
            message: "Authentication configuration error."
        });
    }

    let decoded;

    try {
        decoded = jwt.verify(token, process.env.JWT_SECRET, {
            algorithms: ["HS256"],
            issuer: "idamag",
            audience: "idamag-api"
        });
    } catch (error) {
        return res.status(401).json({
            message: error.name === "TokenExpiredError"
                ? "Session expired. Please log in again."
                : "Invalid authentication token."
        });
    }

    if (
        typeof decoded.sub !== "string" ||
        !/^[1-9]\d*$/.test(decoded.sub) ||
        !Number.isSafeInteger(Number(decoded.sub))
    ) {
        return res.status(401).json({
            message: "Invalid user identity."
        });
    }

    try {
        const user = await User.findByPk(decoded.sub, {
            attributes: [
                "id",
                "firstName",
                "lastName",
                "username",
                "email",
                "role",
                "isActive",
                "officeId",
                "divisionId",
                "requiresPasswordChange"
            ]
        });

        if (!user) {
            return res.status(401).json({
                message: "User account not found."
            });
        }

        if (!user.isActive) {
            return res.status(403).json({
                message: "Your account is inactive."
            });
        }

        if (!VALID_ROLES.includes(user.role)) {
            return res.status(403).json({
                message: "Invalid account role."
            });
        }

        // Use verified database identity, not browser data
        req.user = user.get({ plain: true });

        next();

    } catch (error) {
        console.error("Authentication error:", error.message);

        return res.status(500).json({
            message: "Unable to verify authentication."
        });
    }
}

// Restrict access according to user roles
function requireRole(...allowedRoles) {
    return (req, res, next) => {
        if (!req.user) {
            return res.status(401).json({
                message: "Authentication required."
            });
        }

        if (!allowedRoles.includes(req.user.role)) {
            return res.status(403).json({
                message: "You do not have permission to perform this action."
            });
        }

        next();
    };
}

// Restrict access to administrators
const requireAdmin = requireRole("Admin");

// Enforce mandatory password change
function requirePasswordChanged(req, res, next) {
    if (!req.user) {
        return res.status(401).json({
            message: "Authentication required."
        });
    }

    if (req.user.requiresPasswordChange) {
        return res.status(403).json({
            code: "PASSWORD_CHANGE_REQUIRED",
            message: "Please change your temporary password first."
        });
    }

    next();
}

module.exports = {
    generateToken,
    requireAuth,
    requireRole,
    requireAdmin,
    requirePasswordChanged
};
