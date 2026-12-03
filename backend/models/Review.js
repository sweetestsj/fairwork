// Review model for FairWork marketplace

function wrapDbError(prefix, error) {
  const wrapped = new Error(`${prefix}: ${error.message}`);
  wrapped.code = error.code;
  wrapped.syscall = error.syscall;
  return wrapped;
}

function formatPublicReview(row) {
  return {
    id: row.id,
    job_id: row.job_id,
    job_title: row.job_title ?? null,
    service_name: row.service_name ?? null,
    reviewer_name: row.reviewer_name ?? 'Homeowner',
    rating: Number(row.rating),
    comment: row.comment ?? null,
    created_at: row.created_at
  };
}

class Review {
  constructor(db) {
    this.db = db;
  }

  static formatPublicReview(row) {
    return formatPublicReview(row);
  }

  async findProById(proId) {
    try {
      const result = await this.db.query(
        'SELECT user_id, rating FROM pros WHERE user_id = $1',
        [proId]
      );
      if (!result.rows || result.rows.length === 0) {
        return null;
      }
      return result.rows[0];
    } catch (error) {
      throw wrapDbError('Failed to look up pro', error);
    }
  }

  async getReviewsByProId(proId) {
    const sql = `
      SELECT
        r.id,
        r.job_id,
        j.title AS job_title,
        s.name AS service_name,
        COALESCE(
          NULLIF(TRIM(u.name), ''),
          NULLIF(TRIM(CONCAT(u.first_name, ' ', u.last_name)), ''),
          'Homeowner'
        ) AS reviewer_name,
        r.rating,
        r.comment,
        r.created_at
      FROM reviews r
      JOIN jobs j ON r.job_id = j.id
      LEFT JOIN services s ON j.service_id = s.id
      JOIN users u ON r.reviewer_id = u.id
      WHERE r.reviewee_id = $1
      ORDER BY r.created_at DESC
    `;

    try {
      const result = await this.db.query(sql, [proId]);
      const rows = (result && result.rows) || [];
      return rows.map(formatPublicReview);
    } catch (error) {
      throw wrapDbError('Failed to fetch pro reviews', error);
    }
  }
}

module.exports = Review;
