const { query } = require('../config/database');
const bcrypt = require('bcryptjs');

class User {
  // Create a new user
  static async createUser(userData) {
    const { name, email, password, role } = userData;

    try {
      // Hash the password
      const saltRounds = 10;
      const hashedPassword = await bcrypt.hash(password, saltRounds);

      // Create user - this will throw a constraint violation if email already exists
      const result = await query(
        'INSERT INTO users (name, email, password_hash, role) VALUES ($1, $2, $3, $4) RETURNING id, name, email, role, created_at',
        [name, email, hashedPassword, role]
      );

      return result.rows[0];
    } catch (error) {
      // Check for unique violation error (PostgreSQL specific)
      if (error.code === '23505') {
        throw new Error('A user with this email already exists');
      }

      // If it's a different kind of database error, re-throw the original error
      throw error;
    }
  }

  // Find user by email
  static async findUserByEmail(email) {
    try {
      const result = await query(
        'SELECT id, name, email, password_hash, role, created_at FROM users WHERE email = $1',
        [email]
      );

      if (result.rows.length === 0) {
        return null;
      }

      return result.rows[0];
    } catch (error) {
      throw new Error(`Failed to find user: ${error.message}`);
    }
  }

  // Validate user credentials
  static async validateUserCredentials(email, password) {
    try {
      const user = await this.findUserByEmail(email);

      if (!user) {
        return null;
      }

      // Compare password hash
      const isValid = await bcrypt.compare(password, user.password_hash);

      if (!isValid) {
        return null;
      }

      // Remove password hash from returned user object
      const { password_hash, ...userWithoutHash } = user;
      return userWithoutHash;
    } catch (error) {
      throw new Error(`Failed to validate credentials: ${error.message}`);
    }
  }

  // Get user by ID
  static async getUserById(id) {
    try {
      const result = await query(
        'SELECT id, name, email, role, phone, address, created_at FROM users WHERE id = $1',
        [id]
      );

      if (result.rows.length === 0) {
        return null;
      }

      return result.rows[0];
    } catch (error) {
      throw new Error(`Failed to get user: ${error.message}`);
    }
  }

  // Update user profile
  static async updateUser(id, userData) {
    const { name, email, phone, address } = userData;

    try {
      let queryText = '';
      const values = [];
      let index = 1;

      // Build dynamic update query
      if (name !== undefined) {
        queryText += `name = $${index}, `;
        values.push(name);
        index++;
      }

      if (email !== undefined) {
        queryText += `email = $${index}, `;
        values.push(email);
        index++;
      }

      if (phone !== undefined) {
        queryText += `phone = $${index}, `;
        values.push(phone === null || phone === '' ? null : String(phone).trim());
        index++;
      }

      if (address !== undefined) {
        queryText += `address = $${index}, `;
        values.push(address === null ? null : typeof address === 'string' ? address : JSON.stringify(address));
        index++;
      }

      // Remove trailing comma and space
      queryText = queryText.slice(0, -2);

      // Add ID to values array for WHERE clause
      values.push(id);

      // Construct final query
      const finalQuery = `UPDATE users SET ${queryText} WHERE id = $${index} RETURNING id, name, email, role, phone, address, created_at`;

      const result = await query(finalQuery, values);

      if (result.rows.length === 0) {
        throw new Error('User not found');
      }

      return result.rows[0];
    } catch (error) {
      // Check for unique violation error (PostgreSQL specific)
      if (error.code === '23505') {
        throw new Error('A user with this email already exists');
      }

      throw error;
    }
  }

  // Change password for authenticated user
  static async changePassword(id, currentPassword, newPassword) {
    const userRes = await query(
      'SELECT id, password_hash FROM users WHERE id = $1',
      [id]
    );
    if (!userRes.rows || userRes.rows.length === 0) {
      const err = new Error('User not found');
      err.statusCode = 404;
      throw err;
    }

    const isMatch = await bcrypt.compare(currentPassword, userRes.rows[0].password_hash);
    if (!isMatch) {
      const err = new Error('Current password is incorrect');
      err.statusCode = 401;
      throw err;
    }

    const hashed = await bcrypt.hash(newPassword, 10);
    await query(
      'UPDATE users SET password_hash = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2',
      [hashed, id]
    );
    return true;
  }

  // Validate user data
  static validateUserData(userData) {
    const { name, email, password, role } = userData;

    if (!name || name.trim() === '') {
      throw new Error('Name is required');
    }

    if (!email || email.trim() === '') {
      throw new Error('Email is required');
    }

    // Basic email validation
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      throw new Error('Invalid email format');
    }

    if (!password || password.length < 6) {
      throw new Error('Password must be at least 6 characters long');
    }

    if (!role || (role !== 'homeowner' && role !== 'pro')) {
      throw new Error('Role must be either "homeowner" or "pro"');
    }
  }
}

module.exports = User;