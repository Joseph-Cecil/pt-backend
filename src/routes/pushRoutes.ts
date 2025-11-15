import express from 'express';
import { 
  saveFCMToken, 
  removeFCMToken, 
  getFCMStatus, 
  sendTestNotification,
  getFirebaseConfig
} from '../controllers/PushController';
import { authenticate } from '../middleware/auth'; // Your auth middleware

const router = express.Router();

// Firebase config (VAPID key)
router.get('/firebase-config', getFirebaseConfig);

// All routes require authentication
router.use(authenticate);

// FCM token management
router.post('/fcm-token', saveFCMToken);
router.delete('/fcm-token', removeFCMToken);
router.get('/fcm-status', getFCMStatus);

// Test notification
router.post('/test', sendTestNotification);


export default router;