// Quote model for FairWork marketplace

class Quote {
  constructor(db) {
    this.db = db;
  }

  // Create a new quote
  async createQuote(jobId, proId, amount, description) {
    const query = `
      INSERT INTO quotes (job_id, pro_id, amount, description, status)
      VALUES ($1, $2, $3, $4, 'active')
      RETURNING id, job_id, pro_id, amount, description, status, submitted_at
    `;

    try {
      const result = await this.db.query(query, [jobId, proId, amount, description]);
      return result.rows[0];
    } catch (error) {
      throw new Error(`Error creating quote: ${error.message}`);
    }
  }

  // Check if there's an active quote for a job/pro combination
  async hasActiveQuoteForJob(jobId, proId) {
    const query = `
      SELECT id FROM quotes
      WHERE job_id = $1 AND pro_id = $2 AND status = 'active'
      LIMIT 1
    `;

    try {
      const result = await this.db.query(query, [jobId, proId]);
      return result.rows.length > 0;
    } catch (error) {
      throw new Error(`Error checking active quote: ${error.message}`);
    }
  }
}

module.exports = Quote;