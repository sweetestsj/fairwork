const fs = require('fs');
const Pro = require('../models/Pro');
const { isValidUuid } = require('../utils/validation');

// Defense-in-depth strict public allowlist (never leaks credentials or PII)
function formatPublicPro(row) {
  const rawCats = row.service_categories;
  const serviceCategories = Array.isArray(rawCats)
    ? rawCats.filter((v) => typeof v === 'string' && v.trim() !== '').map((v) => v.trim())
    : [];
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
  if (serviceCategories.length > 0) {
    formatted.service_categories = serviceCategories;
  }
  if (row.bio !== undefined && row.bio !== null && row.bio !== '') {
    formatted.bio = row.bio;
  }
  if (row.service_area !== undefined && row.service_area !== null && row.service_area !== '') {
    formatted.service_area = row.service_area;
  }
  return formatted;
}

// Get pro profile endpoint
const getProProfile = async (req, res) => {
  try {
    // Load fresh pro profile from database using authenticated user ID
    const profile = await Pro.getProProfile(req.user.id);

    if (!profile) {
      return res.status(404).json({
        error: 'Profile not found',
        message: 'Pro profile could not be found'
      });
    }

    res.status(200).json({
      message: 'Profile retrieved successfully',
      profile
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

// Update pro profile endpoint
const updateProProfile = async (req, res) => {
  try {
    // The user is already authenticated via middleware
    const userId = req.user.id;

    // Extract ONLY allowlisted profile fields; strip/ignore verified, rating, completed_jobs,
    // certificate_of_insurance, and business_registration
    const body = req.body || {};
    const { business_name, license_number, service_categories, bio, service_area } = body;

    // Validate that at least one allowlisted field is provided for update
    if (
      business_name === undefined &&
      license_number === undefined &&
      service_categories === undefined &&
      bio === undefined &&
      service_area === undefined
    ) {
      return res.status(400).json({
        error: 'At least one of business_name or license_number must be provided for update'
      });
    }

    if (business_name !== undefined && business_name !== null && typeof business_name !== 'string') {
      return res.status(400).json({
        error: 'business_name must be a string'
      });
    }

    if (license_number !== undefined && license_number !== null && typeof license_number !== 'string') {
      return res.status(400).json({
        error: 'license_number must be a string'
      });
    }

    if (bio !== undefined && bio !== null && typeof bio !== 'string') {
      return res.status(400).json({
        error: 'bio must be a string'
      });
    }

    if (service_area !== undefined && service_area !== null && typeof service_area !== 'string') {
      return res.status(400).json({
        error: 'service_area must be a string'
      });
    }

    if (service_categories !== undefined && !Array.isArray(service_categories)) {
      return res.status(400).json({
        error: 'service_categories must be an array of strings'
      });
    }

    const profileData = {};
    if (business_name !== undefined) {
      profileData.business_name = business_name === null ? null : business_name.trim();
    }
    if (license_number !== undefined) {
      profileData.license_number = license_number === null ? null : license_number.trim();
    }
    if (bio !== undefined) {
      profileData.bio = bio === null ? null : bio.trim();
    }
    if (service_area !== undefined) {
      profileData.service_area = service_area === null ? null : service_area.trim();
    }
    if (service_categories !== undefined) {
      profileData.service_categories = service_categories
        .filter((item) => typeof item === 'string' && item.trim() !== '')
        .map((item) => item.trim());
    }

    // Update pro profile in database
    const result = await Pro.upsertProProfile(userId, profileData);

    res.status(200).json({
      message: 'Profile updated successfully',
      profile: result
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

// Upload pro credentials endpoint
const uploadCredentials = async (req, res) => {
  // Extract file paths from the request
  const certificateOfInsurance = req.files?.certificate_of_insurance?.[0]?.path || null;
  const businessRegistration = req.files?.business_registration?.[0]?.path || null;
  const uploadedPaths = [certificateOfInsurance, businessRegistration].filter(Boolean);

  try {
    // The user is already authenticated via middleware
    const userId = req.user.id;

    if (!certificateOfInsurance && !businessRegistration) {
      return res.status(400).json({
        error: 'No files uploaded',
        message: 'At least one credential file (certificate_of_insurance or business_registration) is required'
      });
    }

    // Upsert credentials in database
    const result = await Pro.updateCredentials(userId, certificateOfInsurance, businessRegistration);

    res.status(200).json({
      message: 'Credentials uploaded successfully',
      profile: result
    });
  } catch (error) {
    console.error('Credential upload error:', error);

    // Clean up newly uploaded files so failed DB updates do not leave orphaned files on disk
    await Promise.all(
      uploadedPaths.map((filePath) => fs.promises.unlink(filePath).catch(() => {}))
    );

    // Handle database connection errors
    if (error.code === 'ENOTFOUND' || error.syscall === 'getaddrinfo') {
      return res.status(503).json({
        error: 'Service unavailable',
        message: 'Database connection failed'
      });
    }

    // Default to 500 for server errors
    res.status(500).json({
      error: 'Failed to upload credentials',
      message: error.message
    });
  }
};

// Get pro verification status endpoint
const getVerificationStatus = async (req, res) => {
  try {
    // Load fresh pro profile from database using authenticated user ID
    const profile = await Pro.getProProfile(req.user.id);

    if (!profile) {
      return res.status(404).json({
        error: 'Profile not found',
        message: 'Pro profile could not be found'
      });
    }

    res.status(200).json({
      message: 'Verification status retrieved successfully',
      profile
    });
  } catch (error) {
    console.error('Verification status retrieval error:', error);

    // Handle database connection errors
    if (error.code === 'ENOTFOUND' || error.syscall === 'getaddrinfo') {
      return res.status(503).json({
        error: 'Service unavailable',
        message: 'Database connection failed'
      });
    }

    res.status(500).json({
      error: 'Failed to retrieve verification status',
      message: error.message
    });
  }
};

// Verify pro credentials endpoint (admin only)
const verifyProCredentials = async (req, res) => {
  try {
    const userId = req.params.userId;
    let verified = true;

    if (req.body && req.body.verified !== undefined) {
      if (typeof req.body.verified !== 'boolean') {
        return res.status(400).json({
          error: 'Invalid verification status',
          message: 'verified must be a boolean'
        });
      }
      verified = req.body.verified;
    }

    // Verify the pro credentials in database
    const result = await Pro.verifyProCredentials(userId, verified);

    if (!result) {
      return res.status(404).json({
        error: 'Profile not found',
        message: 'Pro profile could not be found'
      });
    }

    res.status(200).json({
      message: verified
        ? 'Pro credentials verified successfully'
        : 'Pro verification status updated successfully',
      profile: result
    });
  } catch (error) {
    console.error('Verification error:', error);

    // Handle database connection errors
    if (error.code === 'ENOTFOUND' || error.syscall === 'getaddrinfo') {
      return res.status(503).json({
        error: 'Service unavailable',
        message: 'Database connection failed'
      });
    }

    res.status(500).json({
      error: 'Failed to verify credentials',
      message: error.message
    });
  }
};

// List public merit-ranked pros (GET /api/pros)
const listPublicPros = async (req, res) => {
  try {
    const queryParams = (req && req.query) || {};
    const filters = {};

    if (queryParams.category !== undefined) {
      if (typeof queryParams.category !== 'string') {
        return res.status(400).json({
          success: false,
          error: 'Invalid filter',
          message: 'category query parameter must be a string'
        });
      }
      if (queryParams.category.trim() !== '') {
        filters.category = queryParams.category.trim();
      }
    }

    if (queryParams.service !== undefined) {
      if (typeof queryParams.service !== 'string') {
        return res.status(400).json({
          success: false,
          error: 'Invalid filter',
          message: 'service query parameter must be a string'
        });
      }
      if (queryParams.service.trim() !== '') {
        filters.service = queryParams.service.trim();
      }
    }

    if (queryParams.q !== undefined) {
      if (typeof queryParams.q !== 'string') {
        return res.status(400).json({
          success: false,
          error: 'Invalid filter',
          message: 'q query parameter must be a string'
        });
      }
      if (queryParams.q.trim() !== '') {
        filters.q = queryParams.q.trim();
      }
    }

    if (queryParams.verified !== undefined) {
      if (typeof queryParams.verified !== 'string') {
        return res.status(400).json({
          success: false,
          error: 'Invalid filter',
          message: 'verified query parameter must be true or false'
        });
      }
      const normalizedVerified = queryParams.verified.trim().toLowerCase();
      if (normalizedVerified !== '') {
        if (normalizedVerified === 'true') {
          filters.verified = true;
        } else if (normalizedVerified === 'false') {
          filters.verified = false;
        } else {
          return res.status(400).json({
            success: false,
            error: 'Invalid filter',
            message: 'verified query parameter must be true or false'
          });
        }
      }
    }

    const rows = await Pro.listPublicPros(filters);
    const data = (rows || []).map(formatPublicPro);

    return res.status(200).json({
      success: true,
      count: data.length,
      data
    });
  } catch (error) {
    if (error && (error.code === 'ENOTFOUND' || error.syscall === 'getaddrinfo')) {
      return res.status(503).json({
        success: false,
        error: 'Service unavailable',
        message: 'Database connection failed'
      });
    }

    const errorMessage = error && typeof error.message === 'string' ? error.message : 'An unknown error occurred';
    return res.status(500).json({
      success: false,
      error: 'Failed to fetch pros',
      message: errorMessage
    });
  }
};

// Get public pro profile by ID (GET /api/pros/:id)
const getPublicProById = async (req, res) => {
  try {
    const proId = req && req.params && req.params.id;
    if (!isValidUuid(proId)) {
      return res.status(400).json({
        success: false,
        error: 'Invalid pro ID',
        message: 'Pro ID must be a valid UUID'
      });
    }

    const pro = await Pro.getPublicProById(proId);
    if (!pro) {
      return res.status(404).json({
        success: false,
        error: 'Pro not found',
        message: 'Pro profile could not be found'
      });
    }

    return res.status(200).json({
      success: true,
      data: formatPublicPro(pro)
    });
  } catch (error) {
    if (error && (error.code === 'ENOTFOUND' || error.syscall === 'getaddrinfo')) {
      return res.status(503).json({
        success: false,
        error: 'Service unavailable',
        message: 'Database connection failed'
      });
    }

    const errorMessage = error && typeof error.message === 'string' ? error.message : 'An unknown error occurred';
    return res.status(500).json({
      success: false,
      error: 'Failed to retrieve pro profile',
      message: errorMessage
    });
  }
};

module.exports = {
  getProProfile,
  updateProProfile,
  uploadCredentials,
  getVerificationStatus,
  verifyProCredentials,
  listPublicPros,
  getPublicProById
};