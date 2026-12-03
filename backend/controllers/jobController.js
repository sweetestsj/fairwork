// Job controller for FairWork marketplace

const Job = require('../models/job');

function parseStrictBudget(budget) {
  if (
    typeof budget === 'boolean' ||
    Array.isArray(budget) ||
    (typeof budget !== 'number' && typeof budget !== 'string') ||
    (typeof budget === 'string' && budget.trim() === '')
  ) {
    return null;
  }
  const parsedBudget = Number(budget);
  if (Number.isNaN(parsedBudget) || !Number.isFinite(parsedBudget) || parsedBudget <= 0) {
    return null;
  }
  return parsedBudget;
}

class JobController {
  constructor(db) {
    this.jobModel = new Job(db);
  }

  // Get all jobs with optional filtering and sorting
  async getAllJobs(req, res) {
    try {
      // Ensure req and req.query exist to prevent "Cannot read properties of undefined (reading 'query')"
      const request = req || {};
      const query = (request && request.query) || {};
      const { category, minPrice, maxPrice, datePosted, sort, sortBy, status, homeownerId, homeowner_id } = query;

      // Build filter object for the database query
      const filters = {};
      if (category) filters.category = category;
      if (minPrice !== undefined && minPrice !== '') {
        const parsedMin = parseFloat(minPrice);
        if (!Number.isNaN(parsedMin)) filters.minPrice = parsedMin;
      }
      if (maxPrice !== undefined && maxPrice !== '') {
        const parsedMax = parseFloat(maxPrice);
        if (!Number.isNaN(parsedMax)) filters.maxPrice = parsedMax;
      }
      if (datePosted) {
        const parsedDate = new Date(datePosted);
        if (Number.isNaN(parsedDate.getTime())) {
          return res.status(400).json({
            success: false,
            message: 'Invalid datePosted filter'
          });
        }
        filters.datePosted = datePosted;
      }
      if (status) filters.status = status;
      const resolvedHomeownerId = homeownerId || homeowner_id;
      if (resolvedHomeownerId) filters.homeownerId = resolvedHomeownerId;

      // Determine sort order with enhanced sorting options
      const sortParam = sort || sortBy;
      let sortOrder = 'j.created_at DESC';
      if (sortParam === 'budget') {
        sortOrder = 'j.budget DESC';
      } else if (sortParam === 'category') {
        sortOrder = 's.category ASC';
      } else if (sortParam === 'date') {
        sortOrder = 'j.created_at DESC';
      } else if (sortParam === 'date_asc') {
        sortOrder = 'j.created_at ASC';
      } else if (sortParam === 'title') {
        sortOrder = 'j.title ASC';
      }

      const jobs = await this.jobModel.getAllJobs(filters, sortOrder);
      res.json({
        success: true,
        count: jobs.length,
        data: jobs
      });
    } catch (error) {
      // Ensure error.message is properly handled to prevent null reference
      const errorMessage = error && typeof error.message === 'string' ? error.message : 'An unknown error occurred';
      const statusCode = error && error.statusCode === 400 ? 400 : 500;
      res.status(statusCode).json({
        success: false,
        message: errorMessage
      });
    }
  }

  // Get jobs by category
  async getJobsByCategory(req, res) {
    try {
      // Ensure req exists to prevent "Cannot read properties of undefined (reading 'params')"
      const request = req || {};
      const { category } = request.params;

      // Validate that category is provided and is a string
      if (!category) {
        return res.status(400).json({
          success: false,
          message: 'Category is required'
        });
      }

      if (typeof category !== 'string') {
        return res.status(400).json({
          success: false,
          message: 'Category must be a string'
        });
      }

      // Check for potentially malicious input patterns
      if (category.length > 100) {
        return res.status(400).json({
          success: false,
          message: 'Category is too long'
        });
      }

      // Basic sanitization to prevent common injection patterns
      const sanitizedCategory = category.trim();
      if (sanitizedCategory === '') {
        return res.status(400).json({
          success: false,
          message: 'Category cannot be empty'
        });
      }

      // Pass filters as an object instead of a string to getAllJobs
      const jobs = await this.jobModel.getAllJobs({ category: sanitizedCategory }, 'j.created_at DESC');
      res.json({
        success: true,
        count: jobs.length,
        data: jobs
      });
    } catch (error) {
      // Handle database errors specifically - make sure error.message is a string before using .includes()
      if (error && error.message && typeof error.message === 'string' && error.message.includes('invalid input')) {
        return res.status(400).json({
          success: false,
          message: 'Invalid category provided'
        });
      }

      // Ensure error.message is properly handled to prevent null reference
      const errorMessage = error && typeof error.message === 'string' ? error.message : 'An unknown error occurred';
      res.status(500).json({
        success: false,
        message: errorMessage
      });
    }
  }

  // Get job by ID
  async getJobById(req, res) {
    try {
      // Ensure req exists to prevent "Cannot read properties of undefined (reading 'params')"
      const request = req || {};
      const { id } = request.params;
      const job = await this.jobModel.getJobById(id);

      if (!job) {
        return res.status(404).json({
          success: false,
          message: 'Job not found'
        });
      }

      res.json({
        success: true,
        data: job
      });
    } catch (error) {
      // Ensure error.message is properly handled to prevent null reference
      const errorMessage = error && typeof error.message === 'string' ? error.message : 'An unknown error occurred';
      res.status(500).json({
        success: false,
        message: errorMessage
      });
    }
  }

  // Create a new job
  async createJob(req, res) {
    try {
      const request = req || {};
      const body = request.body || {};
      const { title, description, budget, location } = body;
      const serviceId = body.service_id !== undefined ? body.service_id : body.serviceId;

      // Extract homeowner_id strictly from JWT token (never trust req.body.homeowner_id)
      const homeownerId = request.user?.id;
      if (!homeownerId) {
        return res.status(401).json({
          success: false,
          message: 'Homeowner ID not found in token'
        });
      }

      // Validate required fields
      if (
        !title || typeof title !== 'string' || title.trim() === '' ||
        !description || typeof description !== 'string' || description.trim() === '' ||
        !serviceId
      ) {
        return res.status(400).json({
          success: false,
          message: 'Title, description, and service_id are required'
        });
      }

      // Validate optional budget
      let parsedBudget = budget;
      if (budget !== undefined && budget !== null) {
        parsedBudget = parseStrictBudget(budget);
        if (parsedBudget === null) {
          return res.status(400).json({
            success: false,
            message: 'Budget must be a valid positive number'
          });
        }
      }

      // Validate optional location
      if (location !== undefined) {
        try {
          Job.normalizeLocation(location);
        } catch (locErr) {
          return res.status(400).json({
            success: false,
            message: locErr.message
          });
        }
      }

      const job = await this.jobModel.createJob({
        title: title.trim(),
        description: description.trim(),
        serviceId,
        homeownerId,
        budget: parsedBudget,
        location
      });

      res.status(201).json({
        success: true,
        data: job
      });
    } catch (error) {
      const errorMessage = error && typeof error.message === 'string' ? error.message : 'An unknown error occurred';
      res.status(500).json({
        success: false,
        message: errorMessage
      });
    }
  }

  // Update an open job
  async updateJob(req, res) {
    try {
      const request = req || {};
      const { id } = request.params || {};
      const body = request.body || {};
      const { title, description, budget, location } = body;
      const serviceId = body.service_id !== undefined ? body.service_id : body.serviceId;

      // Verify job exists
      const job = await this.jobModel.getJobById(id);
      if (!job) {
        return res.status(404).json({
          success: false,
          message: 'Job not found'
        });
      }

      // Verify homeowner owns the job
      if (job.homeowner_id !== request.user?.id) {
        return res.status(403).json({
          success: false,
          message: 'Unauthorized to update this job'
        });
      }

      // Verify job is open
      if (job.status !== 'open') {
        return res.status(400).json({
          success: false,
          message: 'Only open jobs can be updated'
        });
      }

      const updatePayload = {};

      if (title !== undefined) {
        if (typeof title !== 'string' || title.trim() === '') {
          return res.status(400).json({
            success: false,
            message: 'Title must be a non-empty string'
          });
        }
        updatePayload.title = title.trim();
      }

      if (description !== undefined) {
        if (typeof description !== 'string' || description.trim() === '') {
          return res.status(400).json({
            success: false,
            message: 'Description must be a non-empty string'
          });
        }
        updatePayload.description = description.trim();
      }

      if (serviceId !== undefined) {
        if (!serviceId) {
          return res.status(400).json({
            success: false,
            message: 'service_id cannot be empty'
          });
        }
        updatePayload.serviceId = serviceId;
      }

      if (budget !== undefined) {
        if (budget === null) {
          updatePayload.budget = null;
        } else {
          const parsedBudget = parseStrictBudget(budget);
          if (parsedBudget === null) {
            return res.status(400).json({
              success: false,
              message: 'Budget must be a valid positive number'
            });
          }
          updatePayload.budget = parsedBudget;
        }
      }

      if (location !== undefined) {
        try {
          Job.normalizeLocation(location);
        } catch (locErr) {
          return res.status(400).json({
            success: false,
            message: locErr.message
          });
        }
        updatePayload.location = location;
      }

      if (Object.keys(updatePayload).length === 0) {
        return res.status(400).json({
          success: false,
          message: 'At least one field (title, description, service_id, budget, location) must be provided for update'
        });
      }

      const updatedJob = await this.jobModel.updateJob(id, updatePayload);

      if (!updatedJob) {
        return res.status(400).json({
          success: false,
          message: 'Only open jobs can be updated'
        });
      }

      res.json({
        success: true,
        data: updatedJob
      });
    } catch (error) {
      const errorMessage = error && typeof error.message === 'string' ? error.message : 'An unknown error occurred';
      res.status(500).json({
        success: false,
        message: errorMessage
      });
    }
  }

  // Soft-cancel an open job
  async deleteJob(req, res) {
    try {
      const request = req || {};
      const { id } = request.params || {};

      // Verify job exists
      const job = await this.jobModel.getJobById(id);
      if (!job) {
        return res.status(404).json({
          success: false,
          message: 'Job not found'
        });
      }

      // Verify homeowner owns the job
      if (job.homeowner_id !== request.user?.id) {
        return res.status(403).json({
          success: false,
          message: 'Unauthorized to delete this job'
        });
      }

      // Verify job is open
      if (job.status !== 'open') {
        return res.status(400).json({
          success: false,
          message: 'Only open jobs can be cancelled'
        });
      }

      const cancelledJob = await this.jobModel.deleteJob(id);

      if (!cancelledJob) {
        return res.status(400).json({
          success: false,
          message: 'Only open jobs can be cancelled'
        });
      }

      res.json({
        success: true,
        message: 'Job cancelled successfully',
        data: cancelledJob
      });
    } catch (error) {
      const errorMessage = error && typeof error.message === 'string' ? error.message : 'An unknown error occurred';
      res.status(500).json({
        success: false,
        message: errorMessage
      });
    }
  }
}

module.exports = JobController;