const path = require('path');

// Mock fs module to avoid actual file system operations during tests
jest.mock('fs', () => ({
  promises: {
    access: jest.fn(),
    mkdir: jest.fn(),
    writeFile: jest.fn(),
    unlink: jest.fn()
  }
}));

const fs = require('fs').promises;
const { validateFile, saveFile, deleteFile } = require('../services/storage');

describe('Storage Service', () => {
  const mockFileBuffer = Buffer.from('test content');
  const expectedUploadDir = path.resolve(__dirname, '../uploads');
  const expectedTestPdfPath = path.join(expectedUploadDir, 'test.pdf');

  beforeEach(() => {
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
      fs.access.mockResolvedValue();
      fs.writeFile.mockResolvedValue();

      const result = await saveFile(mockFileBuffer, 'test.pdf');

      expect(result).toBe(expectedTestPdfPath);
      expect(fs.writeFile).toHaveBeenCalledWith(
        expectedTestPdfPath,
        mockFileBuffer
      );
    });

    it('should create uploads directory if it does not exist', async () => {
      fs.access.mockRejectedValue(new Error('Directory not found'));
      fs.mkdir.mockResolvedValue();
      fs.writeFile.mockResolvedValue();

      const result = await saveFile(mockFileBuffer, 'test.pdf');

      expect(result).toBe(expectedTestPdfPath);
      expect(fs.mkdir).toHaveBeenCalledWith(
        expectedUploadDir,
        { recursive: true }
      );
    });
  });

  describe('deleteFile', () => {
    it('should delete file successfully', async () => {
      fs.unlink.mockResolvedValue();

      const result = await deleteFile('test.pdf');

      expect(result).toBe(true);
      expect(fs.unlink).toHaveBeenCalledWith(expectedTestPdfPath);
    });

    it('should return false when file does not exist', async () => {
      fs.unlink.mockRejectedValue(new Error('File not found'));

      const result = await deleteFile('nonexistent.pdf');

      expect(result).toBe(false);
    });
  });
});