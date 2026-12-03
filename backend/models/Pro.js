const { query } = require('../config/database');

function wrapDbError(prefix, error) {
  const wrapped = new Error(`${prefix}: ${error.message}`);
  wrapped.code = error.code;
  wrapped.syscall = error.syscall;
  return wrapped;
}

class Pro {
  // Get pro profile by user ID
  static async getProProfile(userId) {
    try {
      const result = await query(
        'SELECT user_id, business_name, license_number, certificate_of_insurance, business_registration, verified, rating, completed_jobs, created_at, updated_at FROM pros WHERE user_id = $1',
        [userId]
      );

      if (result.rows.length === 0) {
        return null;
      }

      return result.rows[0];
    } catch (error) {
      throw wrapDbError('Failed to get pro profile', error);
    }
  }

  // Upsert pro profile data (ONLY business_name and license_number; preserves verification, metrics, and credentials)
  static async upsertProProfile(userId, profileData = {}) {
    const { business_name, license_number } = profileData;
    const hasBusinessName = business_name !== undefined;
    const hasLicenseNumber = license_number !== undefined;

    try {
      const result = await query(
        `INSERT INTO pros (user_id, business_name, license_number)
         VALUES ($1, $2, $3)
         ON CONFLICT (user_id) DO UPDATE SET
           business_name = CASE WHEN $4 THEN EXCLUDED.business_name ELSE pros.business_name END,
           license_number = CASE WHEN $5 THEN EXCLUDED.license_number ELSE pros.license_number END,
           updated_at = CURRENT_TIMESTAMP
         RETURNING *`,
        [
          userId,
          hasBusinessName ? (business_name || null) : null,
          hasLicenseNumber ? (license_number || null) : null,
          hasBusinessName,
          hasLicenseNumber
        ]
      );

      return result.rows[0];
    } catch (error) {
      throw wrapDbError('Failed to upsert pro profile', error);
    }
  }

  // Upsert credential files for a pro user without overwriting sibling credential and reset verified = FALSE
  static async updateCredentials(userId, certificateOfInsurance, businessRegistration) {
    try {
      const result = await query(
        `INSERT INTO pros (user_id, certificate_of_insurance, business_registration, verified)
         VALUES ($1, $2, $3, FALSE)
         ON CONFLICT (user_id) DO UPDATE SET
           certificate_of_insurance = COALESCE(EXCLUDED.certificate_of_insurance, pros.certificate_of_insurance),
           business_registration = COALESCE(EXCLUDED.business_registration, pros.business_registration),
           verified = FALSE,
           updated_at = CURRENT_TIMESTAMP
         RETURNING *`,
        [
          userId,
          certificateOfInsurance || null,
          businessRegistration || null
        ]
      );

      return result.rows[0];
    } catch (error) {
      throw wrapDbError('Failed to update credentials', error);
    }
  }

  // Verify (or unverify) pro credentials (admin only)
  static async verifyProCredentials(userId, verified = true) {
    try {
      const result = await query(
        'UPDATE pros SET verified = $2, updated_at = CURRENT_TIMESTAMP WHERE user_id = $1 RETURNING *',
        [userId, verified]
      );

      if (result.rows.length === 0) {
        return null;
      }

      return result.rows[0];
    } catch (error) {
      throw wrapDbError('Failed to verify pro credentials', error);
    }
  }
}

module.exports = Pro;