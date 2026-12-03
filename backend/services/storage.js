const fs = require('fs').promises;
const path = require('path');

// Ensure uploads directory exists
const uploadDir = path.join(__dirname, '../uploads');
async function ensureUploadDirectory() {
  try {
    await fs.access(uploadDir);
  } catch (error) {
    // Directory doesn't exist, create it
    await fs.mkdir(uploadDir, { recursive: true });
  }
}

// Validate file type and size
function validateFile(fileBuffer, filename) {
  const maxSize = 5 * 1024 * 1024; // 5 MB in bytes

  if (fileBuffer.length > maxSize) {
    throw new Error('File size exceeds 5MB limit');
  }

  const allowedTypes = ['application/pdf', 'image/jpeg', 'image/png'];
  const fileExtension = path.extname(filename).toLowerCase();

  // Map file extensions to MIME types
  const mimeTypes = {
    '.pdf': 'application/pdf',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png'
  };

  const mimeType = mimeTypes[fileExtension];

  if (!mimeType) {
    throw new Error('Unsupported file type. Only PDF, JPG, and PNG files are allowed.');
  }

  // Validate MIME type matches expected types
  if (!allowedTypes.includes(mimeType)) {
    throw new Error('Unsupported file type. Only PDF, JPG, and PNG files are allowed.');
  }

  return true;
}

// Save file to local storage
async function saveFile(fileBuffer, filename) {
  await ensureUploadDirectory();

  const filePath = path.join(uploadDir, filename);
  await fs.writeFile(filePath, fileBuffer);

  return filePath;
}

// Delete file from local storage
async function deleteFile(filename) {
  const filePath = path.join(uploadDir, filename);
  try {
    await fs.unlink(filePath);
    return true;
  } catch (error) {
    // File might not exist, which is fine
    return false;
  }
}

module.exports = {
  uploadDir,
  validateFile,
  saveFile,
  deleteFile
};