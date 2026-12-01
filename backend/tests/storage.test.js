const fs = require('fs').promises;
const path = require('path');
const { validateFile, saveFile, deleteFile } = require('../services/storage');

// Mock fs module to avoid actual file system operations during tests
jest.mock('fs').mock('fs', () => ({
  promises: {
    access: jest.fn(),
    mkdir: jest.fn(),
    writeFile: jest.fn(),
    unlink: jest.fn()
  }
}));

describe('Storage Service', () => {
  const mockFileBuffer = Buffer.from('test content');

  beforeEach(() => {
    // Clear all mocks before each test
    jest.clearAllMocks();
  });

  describe('validateFile', () => {
    it('should validate PDF file correctly', () => {
      expect(() => validateFile(mockFileBuffer, 'test.pdf')).not.toThrow();
    });

    it('should validate JPG file correctly', () => {
      expect(() => validateFile(mockFileBuffer, 'test.jpg')).not.toThrow();
    });

    it('should validate PNG file correctly', () => {
      expect(() => validateFile(mockFileBuffer, 'test.png')).not.toThrow();
    });

    it('should reject files larger than 5MB', () => {
      const largeBuffer = Buffer.alloc(6 * 1024 * 1024); // 6MB buffer
      expect(() => validateFile(largeBuffer, 'large.pdf')).toThrow('File size exceeds 5MB limit');
    });

    it('should reject unsupported file types', () => {
      expect(() => validateFile(mockFileBuffer, 'test.txt')).toThrow('Unsupported file type. Only PDF, JPG, and PNG files are allowed.');
    });

    it('should reject unsupported file extensions', () => {
      expect(() => validateFile(mockFileBuffer, 'test.doc')).toThrow('Unsupported file type. Only PDF, JPG, and PNG files are allowed.');
    });
  });

  describe('saveFile', () => {
    it('should save file to uploads directory', async () => {
      const mockFilePath = '/backend/uploads/test.pdf';

      // Mock the fs access to simulate directory exists
      require('fs').promises.access.mockResolvedValue();
      require('fs').promises.writeFile.mockResolvedValue();

      const result = await saveFile(mockFileBuffer, 'test.pdf');

      expect(result).toBe('/backend/uploads/test.pdf');
      expect(require('fs').promises.writeFile).toHaveBeenCalledWith(
        mockFilePath,
        mockFileBuffer
      );
    });

    it('should create uploads directory if it does not exist', async () => {
      const mockFilePath = '/backend/uploads/test.pdf';

      // Mock the fs access to simulate directory does not exist
      require('fs').promises.access.mockRejectedValue(new Error('Directory not found'));
      require('fs').promises.mkdir.mockResolvedValue();
      require('fs').promises.writeFile.mockResolvedValue();

      const result = await saveFile(mockFileBuffer, 'test.pdf');

      expect(result).toBe('/backend/uploads/test.pdf');
      expect(require('fs').promises.mkdir).toHaveBeenCalledWith(
        '/backend/uploads',
        { recursive: true }
      );
    });
  });

  describe('deleteFile', () => {
    it('should delete file successfully', async () => {
      require('fs').promises.unlink.mockResolvedValue();

      const result = await deleteFile('test.pdf');

      expect(result).toBe(true);
      expect(require('fs').promises.unlink).toHaveBeenCalledWith(
        '/backend/uploads/test.pdf'
      );
    });

    it('should return false when file does not exist', async () => {
      require('fs').promises.unlink.mockRejectedValue(new Error('File not found'));

      const result = await deleteFile('nonexistent.pdf');

      expect(result).toBe(false);
    });
  });
});