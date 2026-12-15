
const nodemailer = require("nodemailer");
const crypto = require("crypto");

// Prevent HTML injection in email content.
const escapeHtml = (value) =>
  String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[char]));

const sendWelcomeEmail = async (
  userEmail,
  plainPassword,
  username
) => {
  if (!userEmail || !plainPassword || !username) {
    throw new Error("Incomplete account credentials.");
  }

  const emailUser = process.env.EMAIL_USER;
  const emailPassword = process.env.EMAIL_APP_PASSWORD;

  if (!emailUser || !emailPassword) {
    throw new Error("Email service is not configured.");
  }

  const transporter = nodemailer.createTransport({
    service: "gmail",

    auth: {
      user: emailUser,
      pass: emailPassword,
    },

    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 20000,
  });

  try {
    const info = await transporter.sendMail({
      from: `"Ilocos DAmag Portal" <${emailUser}>`,

      to: userEmail,

      subject: "Welcome to Ilocos DAmag - Your Account Details",

      text: `
Welcome to the Ilocos DAmag Portal!

Your account has been created by an administrator.

Username: ${username}
Temporary Password: ${plainPassword}

Please log in and change your temporary password immediately.

Best,
Ilocos DAmag IT Team
      `.trim(),

      html: `
        <div style="
          font-family: Arial, sans-serif;
          max-width: 600px;
          margin: 0 auto;
          padding: 24px;
        ">
          <h2 style="color: #475E3B;">
            Welcome to Ilocos DAmag
          </h2>

          <p>
            Your account has been successfully
            created by an administrator.
          </p>

          <div style="
            background: #f4f7f2;
            padding: 20px;
            border-radius: 8px;
          ">
            <p>
              Username:
              <strong>${escapeHtml(username)}</strong>
            </p>

            <p>
              Temporary Password:
              <strong>${escapeHtml(plainPassword)}</strong>
            </p>
          </div>

          <p style="color: #666; font-size: 14px;">
            For security purposes, please change
            your temporary password upon your first login.
          </p>

          <p>
            Best,<br>
            Ilocos DAmag IT Team
          </p>
        </div>
      `,
    });

    if (!info.accepted?.length || info.rejected?.length) {
      throw new Error("Email recipient was not accepted.");
    }

    console.log("Welcome email accepted by SMTP server.");

    return true;

  } catch (error) {
    console.error(
      "Welcome email delivery failed:",
      error.code || "EMAIL_DELIVERY_FAILED"
    );

    throw new Error("Unable to deliver welcome email.");
  }
};

const generateSecurePassword = () => {
  const upper = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  const lower = "abcdefghijklmnopqrstuvwxyz";
  const nums = "0123456789";
  const symbols = "!@#$%^&*";

  const all = upper + lower + nums + symbols;

  const randomChar = (characters) =>
    characters[crypto.randomInt(characters.length)];

  const password = [
    randomChar(upper),
    randomChar(lower),
    randomChar(nums),
    randomChar(symbols),
  ];

  while (password.length < 16) {
    password.push(randomChar(all));
  }

  // Cryptographically secure Fisher-Yates shuffle.
  for (let i = password.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);

    [password[i], password[j]] = [
      password[j],
      password[i],
    ];
  }

  return password.join("");
};

module.exports = {
  sendWelcomeEmail,
  generateSecurePassword,
};
