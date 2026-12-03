const { query } = require('../config/database');
const { isValidUuid } = require('../utils/validation');

const PUBLIC_PRO_SELECT_COLUMNS = `
  SELECT
    p.user_id,
    COALESCE(
      NULLIF(TRIM(u.name), ''),
      NULLIF(TRIM(CONCAT(u.first_name, ' ', u.last_name)), ''),
      'Unknown Pro'
    ) AS name,
    p.business_name,
    p.license_number,
    p.verified,
    p.rating,
    p.completed_jobs,
    p.service_categories,
    p.bio,
    p.service_area,
    COALESCE((SELECT COUNT(*)::int FROM reviews r WHERE r.reviewee_id = p.user_id), 0) AS review_count,
    p.created_at
  FROM pros p
  JOIN users u ON p.user_id = u.id
`;

function wrapDbError(prefix, error) {
  const wrapped = new Error(`${prefix}: ${error.message}`);
  wrapped.code = error.code;
  wrapped.syscall = error.syscall;
  return wrapped;
}

function normalizeCategories(raw) {
  if (Array.isArray(raw)) {
    return raw.filter((v) => typeof v === 'string' && v.trim() !== '').map((v) => v.trim());
  }
  if (typeof raw === 'string' && raw.trim() !== '') {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.filter((v) => typeof v === 'string' && v.trim() !== '').map((v) => v.trim());
      }
    } catch {
      return [];
    }
  }
  return [];
}

function formatPublicPro(row) {
  const formatted = {
    user_id: row.user_id,
    name: row.name ?? 'Unknown Pro',
    business_name: row.business_name ?? null,
    license_number: row.license_number ?? null,
    verified: Boolean(row.verified),
    rating: Number(row.rating ?? 0),
    completed_jobs: Number(row.completed_jobs ?? 0),
    review_count: Number(row.review_count ?? 0),
    created_at: row.created_at ?? null
  };
  const categories = normalizeCategories(row.service_categories);
  if (categories.length > 0) {
    formatted.service_categories = categories;
  }
  if (row.bio !== undefined && row.bio !== null && row.bio !== '') {
    formatted.bio = row.bio;
  }
  if (row.service_area !== undefined && row.service_area !== null && row.service_area !== '') {
    formatted.service_area = row.service_area;
  }
  return formatted;
}

class Pro {
  static formatPublicPro(row) {
    return formatPublicPro(row);
  }

  // Get pro profile by user ID (authenticated owner / internal server use ONLY)
  static async getProProfile(userId) {
    try {
      const result = await query(
        'SELECT user_id, business_name, license_number, certificate_of_insurance, business_registration, verified, rating, completed_jobs, service_categories, bio, service_area, created_at, updated_at FROM pros WHERE user_id = $1',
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

  // List public pros strictly ranked by merit (zero paid placement) with optional filters
  static async listPublicPros(filters = {}) {
    const whereClauses = [];
    const params = [];
    let paramIndex = 1;

    const category = typeof filters.category === 'string' ? filters.category.trim() : '';
    const service = typeof filters.service === 'string' ? filters.service.trim() : '';
    const searchQuery = typeof filters.q === 'string' ? filters.q.trim() : '';

    if (category || service) {
      const servicePredicates = [];

      if (category) {
        servicePredicates.push(`s.category ILIKE $${paramIndex}`);
        params.push(`%${category}%`);
        paramIndex++;
      }

      if (service) {
        if (isValidUuid(service)) {
          servicePredicates.push(`s.id = $${paramIndex}`);
          params.push(service);
        } else {
          servicePredicates.push(`s.name ILIKE $${paramIndex}`);
          params.push(`%${service}%`);
        }
        paramIndex++;
      }

      whereClauses.push(`
        EXISTS (
          SELECT 1
          FROM jobs j
          JOIN services s ON j.service_id = s.id
          LEFT JOIN quotes q ON q.job_id = j.id AND q.pro_id = p.user_id
          WHERE (q.pro_id = p.user_id OR j.assigned_pro_id = p.user_id)
            AND ${servicePredicates.join(' AND ')}
        )
      `);
    }

    if (filters.verified === true) {
      whereClauses.push('p.verified = TRUE');
    } else if (filters.verified === false) {
      whereClauses.push('p.verified = FALSE');
    }

    if (searchQuery) {
      whereClauses.push(`(
        COALESCE(p.business_name, '') ILIKE $${paramIndex}
        OR COALESCE(u.name, '') ILIKE $${paramIndex}
        OR COALESCE(TRIM(CONCAT(u.first_name, ' ', u.last_name)), '') ILIKE $${paramIndex}
      )`);
      params.push(`%${searchQuery}%`);
      paramIndex++;
    }

    let sql = PUBLIC_PRO_SELECT_COLUMNS;
    if (whereClauses.length > 0) {
      sql += ` WHERE ${whereClauses.join(' AND ')}`;
    }

    // Strict merit-only ranking: verified first, then rating, completed jobs, and tenure (zero paid placement)
    sql += ' ORDER BY p.verified DESC, p.rating DESC, p.completed_jobs DESC, p.created_at ASC';

    try {
      const result = await query(sql, params);
      const rows = (result && result.rows) || [];
      return rows.map(formatPublicPro);
    } catch (error) {
      throw wrapDbError('Failed to list public pros', error);
    }
  }

  // Get public pro profile by user ID (strict public allowlist; zero credentials/PII)
  static async getPublicProById(userId) {
    try {
      const result = await query(
        `${PUBLIC_PRO_SELECT_COLUMNS} WHERE p.user_id = $1`,
        [userId]
      );

      if (!result.rows || result.rows.length === 0) {
        return null;
      }

      return formatPublicPro(result.rows[0]);
    } catch (error) {
      throw wrapDbError('Failed to get public pro profile', error);
    }
  }

  // Upsert pro profile data (ONLY allowlisted profile fields; preserves verification, metrics, and credentials)
  static async upsertProProfile(userId, profileData = {}) {
    const { business_name, license_number, service_categories, bio, service_area } = profileData;
    const hasBusinessName = business_name !== undefined;
    const hasLicenseNumber = license_number !== undefined;
    const hasServiceCategories = service_categories !== undefined;
    const hasBio = bio !== undefined;
    const hasServiceArea = service_area !== undefined;

    try {
      if (!hasServiceCategories && !hasBio && !hasServiceArea) {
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
      }

      const result = await query(
        `INSERT INTO pros (user_id, business_name, license_number, service_categories, bio, service_area)
         VALUES ($1, $2, $3, $6, $7, $8)
         ON CONFLICT (user_id) DO UPDATE SET
           business_name = CASE WHEN $4 THEN EXCLUDED.business_name ELSE pros.business_name END,
           license_number = CASE WHEN $5 THEN EXCLUDED.license_number ELSE pros.license_number END,
           service_categories = CASE WHEN $9 THEN EXCLUDED.service_categories ELSE pros.service_categories END,
           bio = CASE WHEN $10 THEN EXCLUDED.bio ELSE pros.bio END,
           service_area = CASE WHEN $11 THEN EXCLUDED.service_area ELSE pros.service_area END,
           updated_at = CURRENT_TIMESTAMP
         RETURNING *`,
        [
          userId,
          hasBusinessName ? (business_name || null) : null,
          hasLicenseNumber ? (license_number || null) : null,
          hasBusinessName,
          hasLicenseNumber,
          hasServiceCategories ? JSON.stringify(service_categories) : '[]',
          hasBio ? (bio || null) : null,
          hasServiceArea ? (service_area || null) : null,
          hasServiceCategories,
          hasBio,
          hasServiceArea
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