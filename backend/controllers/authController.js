const User = require('../models/User');
const jwt = require('jsonwebtoken');
require('dotenv').config();

// Generate JWT token
const generateToken = (user) => {
  return jwt.sign(
    { id: user.id, name: user.name, email: user.email, role: user.role },
    process.env.JWT_SECRET || 'fairwork_secret_key',
    { expiresIn: '24h' }
  );
};

// Helper function to validate request body
const validateRequestBody = (req, res, requiredFields) => {
  if (!req || !req.body) {
    return res.status(400).json({
      error: 'Request body is required'
    });
  }

  // Special handling for login endpoint - check if all required fields are missing
  if (requiredFields.length === 2 && requiredFields.includes('email') && requiredFields.includes('password')) {
    const emailMissing = !req.body.email;
    const passwordMissing = !req.body.password;

    if (emailMissing && passwordMissing) {
      return res.status(400).json({
        error: 'Email and password are required'
      });
    }
  }

  // General validation for other endpoints
  for (const field of requiredFields) {
    if (!req.body[field]) {
      return res.status(400).json({
        error: `${field} is required`
      });
    }
  }

  return null; // No error, validation passed
};

// Registration endpoint
const register = async (req, res) => {
  try {
    // Ensure request body exists before field-level validation
    const validationError = validateRequestBody(req, res, []);
    if (validationError) return validationError;

    const { name, email, password, role } = req.body;

    // Validate input data
    User.validateUserData({ name, email, password, role });

    // Create user
    const newUser = await User.createUser({ name, email, password, role });

    // Generate token
    const token = generateToken(newUser);

    res.status(201).json({
      message: 'User registered successfully',
      user: {
        id: newUser.id,
        name: newUser.name,
        email: newUser.email,
        role: newUser.role
      },
      token
    });
  } catch (error) {
    console.error('Registration error:', error); // Add logging for debugging

    // Handle database connection errors (like ENOTFOUND)
    if (error.code === 'ENOTFOUND' || error.syscall === 'getaddrinfo') {
      return res.status(503).json({
        error: 'Service unavailable',
        message: 'Database connection failed'
      });
    }

    // Handle PostgreSQL unique constraint violation (email already exists)
    if (error.code === '23505') {
      return res.status(409).json({
        error: 'User already exists',
        message: 'A user with this email already exists'
      });
    }

    // Handle validation errors
    if (error.message.includes('already exists') || error.message.includes('duplicate')) {
      return res.status(409).json({
        error: 'User already exists',
        message: error.message
      });
    }

    // Handle validation errors (from User.validateUserData)
    if (error.message.includes('required') || error.message.includes('invalid') || error.message.includes('format') || error.message.includes('length')) {
      return res.status(400).json({
        error: 'Registration failed',
        message: error.message
      });
    }

    // Handle other database errors
    if (error.message.includes('database') || error.message.includes('DB')) {
      return res.status(500).json({
        error: 'Database error occurred during registration',
        message: error.message
      });
    }

    // Default to 400 for other errors (this should be rare)
    res.status(400).json({
      error: 'Registration failed',
      message: error.message
    });
  }
};

// Login endpoint
const login = async (req, res) => {
  try {
    const rawIdentifier =
      req && req.body && (req.body.email !== undefined ? req.body.email : req.body.username);
    const normalizedBody = req && req.body ? { ...req.body, email: rawIdentifier } : req?.body;
    const normalizedReq = req ? { ...req, body: normalizedBody } : req;

    // Validate request body
    const validationError = validateRequestBody(normalizedReq, res, ['email', 'password']);
    if (validationError) return validationError;

    const { resolveDevLoginEmail } = require('../db/devSeed');
    const resolvedEmail = resolveDevLoginEmail(normalizedBody.email);
    const { password } = normalizedBody;

    // Validate credentials
    const user = await User.validateUserCredentials(resolvedEmail, password);

    if (!user) {
      return res.status(401).json({
        error: 'Invalid credentials',
        message: 'Email or password is incorrect'
      });
    }

    // Generate token
    const token = generateToken(user);

    res.status(200).json({
      message: 'Login successful',
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role
      },
      token
    });
  } catch (error) {
    console.error('Login error:', error); // Add logging for debugging

    // Handle database connection errors (like ENOTFOUND)
    if (error.code === 'ENOTFOUND' || error.syscall === 'getaddrinfo') {
      return res.status(503).json({
        error: 'Service unavailable',
        message: 'Database connection failed'
      });
    }

    // If it's a database-related error, return 500
    if (error.message.includes('database') || error.message.includes('DB')) {
      return res.status(500).json({
        error: 'Database error occurred during login',
        message: error.message
      });
    }

    // For other errors, return 500 as a fallback
    res.status(500).json({
      error: 'Login failed',
      message: error.message
    });
  }
};

// Get user profile endpoint (protected route)
const getProfile = async (req, res) => {
  try {
    // Load fresh user profile from database using authenticated user ID
    const user = await User.getUserById(req.user.id);

    if (!user) {
      return res.status(404).json({
        error: 'User not found',
        message: 'Authenticated user profile could not be found'
      });
    }

    // Remove password hash from the user object if it exists
    const { password_hash, ...userWithoutHash } = user;

    res.status(200).json({
      message: 'Profile retrieved successfully',
      user: userWithoutHash
    });
  } catch (error) {
    console.error('Profile retrieval error:', error);

    // Handle database connection errors
    if (error.code === 'ENOTFOUND' || error.syscall === 'getaddrinfo') {
      return res.status(503).json({
        error: 'Service unavailable',
        message: 'Database connection failed'
      });
    }

    res.status(500).json({
      error: 'Failed to retrieve profile',
      message: error.message
    });
  }
};

// Update user profile endpoint (protected route)
const updateProfile = async (req, res) => {
  try {
    // The user is already authenticated via middleware
    const userId = req.user.id;

    // Extract fields that can be updated
    const { name, email, phone, address } = req.body || {};

    // Validate that at least one field is provided for update
    if (name === undefined && email === undefined && phone === undefined && address === undefined) {
      return res.status(400).json({
        error: 'At least one of name or email must be provided for update'
      });
    }

    // If email is being updated, validate it
    if (email !== undefined) {
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (typeof email !== 'string' || !emailRegex.test(email)) {
        return res.status(400).json({
          error: 'Invalid email format'
        });
      }
    }

    if (phone !== undefined && phone !== null && typeof phone !== 'string') {
      return res.status(400).json({
        error: 'Phone must be a string'
      });
    }

    // Update user in database
    const result = await User.updateUser(userId, { name, email, phone, address });

    // Generate new token with updated information
    const token = generateToken(result);

    res.status(200).json({
      message: 'Profile updated successfully',
      user: {
        id: result.id,
        name: result.name,
        email: result.email,
        role: result.role,
        phone: result.phone ?? null,
        address: result.address ?? null
      },
      token
    });
  } catch (error) {
    console.error('Profile update error:', error);

    // Handle database connection errors
    if (error.code === 'ENOTFOUND' || error.syscall === 'getaddrinfo') {
      return res.status(503).json({
        error: 'Service unavailable',
        message: 'Database connection failed'
      });
    }

    // Handle unique constraint violation (email already exists)
    if (error.code === '23505' || (error.message && error.message.includes('already exists'))) {
      return res.status(409).json({
        error: 'Email already in use',
        message: 'A user with this email already exists'
      });
    }

    // Handle other database errors
    if (error.message.includes('database') || error.message.includes('DB')) {
      return res.status(500).json({
        error: 'Database error occurred during profile update',
        message: error.message
      });
    }

    // Default to 400 for validation errors or other issues
    res.status(400).json({
      error: 'Failed to update profile',
      message: error.message
    });
  }
};

// Change password endpoint (PUT /api/auth/password)
const changePassword = async (req, res) => {
  try {
    const userId = req.user && req.user.id;
    const { current_password, new_password } = req.body || {};

    if (!current_password || typeof current_password !== 'string') {
      return res.status(400).json({
        success: false,
        error: 'Current password is required',
        message: 'Current password is required'
      });
    }

    if (!new_password || typeof new_password !== 'string' || new_password.length < 6) {
      return res.status(400).json({
        success: false,
        error: 'Invalid new password',
        message: 'New password must be at least 6 characters long'
      });
    }

    await User.changePassword(userId, current_password, new_password);
    return res.status(200).json({
      success: true,
      message: 'Password updated successfully'
    });
  } catch (error) {
    if (error && error.statusCode) {
      return res.status(error.statusCode).json({
        success: false,
        error: error.message,
        message: error.message
      });
    }
    return res.status(500).json({
      success: false,
      error: 'Failed to update password',
      message: error?.message || 'An unknown error occurred'
    });
  }
};

// Logout endpoint (client-side token removal)
const logout = async (req, res) => {
  // For JWT tokens, logout is handled client-side by removing the token
  // This endpoint is mainly for API consistency
  res.json({
    message: 'Logout successful'
  });
};

module.exports = {
  register,
  login,
  getProfile,
  updateProfile,
  changePassword,
  logout
};