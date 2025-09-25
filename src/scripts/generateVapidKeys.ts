import webpush from 'web-push';

// Generate VAPID keys for push notifications
const generateVapidKeys = () => {
  try {
    const vapidKeys = webpush.generateVAPIDKeys();
    
    console.log('🔑 VAPID Keys Generated Successfully!');
    console.log('=====================================');
    console.log('');
    console.log('Add these to your .env file:');
    console.log('');
    console.log(`VAPID_PUBLIC_KEY=${vapidKeys.publicKey}`);
    console.log(`VAPID_PRIVATE_KEY=${vapidKeys.privateKey}`);
    console.log(`VAPID_SUBJECT=mailto:admin@agodeliver.com`);
    console.log('');
    console.log('⚠️  IMPORTANT: Keep your private key secure and never commit it to version control!');
    console.log('');
    console.log('📝 Next steps:');
    console.log('1. Copy the keys above to your .env file');
    console.log('2. Restart your backend server');
    console.log('3. Test push notifications in your frontend');
    
    return vapidKeys;
  } catch (error) {
    console.error('❌ Error generating VAPID keys:', error);
    process.exit(1);
  }
};

// Run the script
if (require.main === module) {
  generateVapidKeys();
}

export default generateVapidKeys;
