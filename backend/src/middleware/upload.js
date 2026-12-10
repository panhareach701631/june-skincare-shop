const multer = require('multer');

const IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const PROOF_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']);

const uploadImage = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 6 },
  fileFilter: (_req, file, cb) => {
    if (!IMAGE_MIMES.has(file.mimetype)) {
      const err = new Error('Only JPG, PNG, and WEBP image files are allowed.');
      err.statusCode = 400;
      return cb(err);
    }
    cb(null, true);
  },
});

const uploadProof = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (!PROOF_MIMES.has(file.mimetype)) {
      const err = new Error('Payment proof must be a JPG, PNG, WEBP, or PDF file.');
      err.statusCode = 400;
      return cb(err);
    }
    cb(null, true);
  },
});

module.exports = {
  uploadImage,
  uploadProof,
};
