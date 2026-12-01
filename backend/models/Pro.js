const { query } = require('../config/database');

class Pro {
  // Get pro profile by user ID
  static async getProProfile(userId) {
    try {
      const result = await query(
        'SELECT user_id, business_name, license_number, certificate_of_insurance, business_registration, verified, rating, completed_jobs FROM pros WHERE user_id = $1',
        [userId]
      );

      if (result.rows.length === 0) {
        return null;
      }

      return result.rows[0];
    } catch (error) {
      throw new Error(`Failed to get pro profile: ${error.message}`);
    }
  }

  // Upsert pro profile data
  static async upsertProProfile(userId, profileData) {
    const { business_name, license_number, certificate_of_insurance, business_registration, verified, rating, completed_jobs } = profileData;

    try {
      // Check if the pro profile already exists
      const existingProfile = await this.getProProfile(userId);

      if (existingProfile) {
        // Update existing profile
        const result = await query(
          `UPDATE pros SET
            business_name = $1,
            license_number = $2,
            certificate_of_insurance = $3,
            business_registration = $4,
            verified = $5,
            rating = $6,
            completed_jobs = $7,
            updated_at = CURRENT_TIMESTAMP
            WHERE user_id = $8 RETURNING *`,
          [
            business_name || null,
            license_number || null,
            certificate_of_insurance || null,
            business_registration || null,
            verified !== undefined ? verified : existingProfile.verified,
            rating !== undefined ? rating : existingProfile.rating,
            completed_jobs !== undefined ? completed_jobs : existingProfile.completed_jobs,
            userId
          ]
        );

        return result.rows[0];
      } else {
        // Create new profile
        const result = await query(
          `INSERT INTO pros
            (user_id, business_name, license_number, certificate_of_insurance, business_registration, verified, rating, completed_jobs)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
            RETURNING *`,
          [
            userId,
            business_name || null,
            license_number || null,
            certificate_of_insurance || null,
            business_registration || null,
            verified !== undefined ? verified : false,
            rating !== undefined ? rating : 0.00,
            completed_jobs !== undefined ? completed_jobs : 0
          ]
        );

        return result.rows[0];
      }
    } catch (error) {
      throw new Error(`Failed to upsert pro profile: ${error.message}`);
    }
  }

  // Update credential files for a pro user
  static async updateCredentials(userId, certificateOfInsurance, businessRegistration) {
    try {
      const result = await query(
        `UPDATE pros SET
          certificate_of_insurance = $1,
          business_registration = $2,
          verified = false,
          updated_at = CURRENT_TIMESTAMP
          WHERE user_id = $3 RETURNING *`,
        [
          certificateOfInsurance || null,
          businessRegistration || null,
          userId
        ]
      );

      return result.rows[0];
    } catch (error) {
      throw new Error(`Failed to update credentials: ${error.message}`);
    }
  }

  // Verify pro credentials
  static async verifyProCredentials(userId) {
    try {
      const result = await query(
        'UPDATE pros SET verified = true WHERE user_id = $1 RETURNING *',
        [userId]
      );

      if (result.rows.length === 0) {
        return null;
      }

      return result.rows[0];
    } catch (error) {
      throw new Error(`Failed to verify pro credentials: ${error.message}`);
    }
  }
}

module.exports = Pro;