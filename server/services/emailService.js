const nodemailer = require('nodemailer');

const sendBriefNotification = async (userEmail, briefId) => {
  try {
    if (!process.env.EMAIL_USER || !process.env.EMAIL_PASS) {
      console.log('Skipping email: EMAIL_USER or EMAIL_PASS not set in .env');
      return;
    }

    const transporter = nodemailer.createTransport({
      service: 'gmail', // or configured via env
      auth: {
        user: process.env.EMAIL_USER,
        pass: process.env.EMAIL_PASS,
      },
    });

    const dashboardUrl = process.env.FRONTEND_URL || 'http://localhost:5173';
    const briefUrl = `${dashboardUrl}/briefs/${briefId}`;

    const mailOptions = {
      from: process.env.EMAIL_USER,
      to: userEmail,
      subject: 'Your Daily Brief is Ready!',
      html: `
        <h2>Good morning!</h2>
        <p>Your daily brief has been generated from your saved links.</p>
        <p><a href="${briefUrl}" style="padding: 10px 15px; background: #007bff; color: white; text-decoration: none; border-radius: 5px;">Read your Brief</a></p>
        <p>Or copy this link: ${briefUrl}</p>
      `,
    };

    await transporter.sendMail(mailOptions);
    console.log(`Email sent to ${userEmail}`);
  } catch (error) {
    console.error('Error sending email:', error);
  }
};

module.exports = { sendBriefNotification };
