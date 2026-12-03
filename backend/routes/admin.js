const express = require('express');
const router = express.Router();
const { authenticateToken, requireAdmin } = require('../middleware/auth');
const adminController = require('../controllers/adminController');

// Every /api/admin/* endpoint requires an authenticated admin JWT
router.use(authenticateToken, requireAdmin);

router.get('/overview', adminController.getOverview);
router.get('/pros', adminController.listAdminPros);
router.get('/jobs', adminController.listAdminJobs);
router.delete('/jobs/:id', adminController.cancelAdminJob);

router.post('/services', adminController.createAdminService);
router.put('/services/:id', adminController.updateAdminService);
router.delete('/services/:id', adminController.deleteAdminService);

module.exports = router;
