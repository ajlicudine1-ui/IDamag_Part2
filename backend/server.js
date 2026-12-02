const express = require("express");

const corsModule = require("cors");
const cors = corsModule.default || corsModule;

const dotenv = require("dotenv");
const bcrypt = require("bcryptjs");
const { google } = require("googleapis");

// Load environment variables before database/model modules.
dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;

// ============================================================
// CHATBOT ROUTER LOADER
// ============================================================
  
function resolveRouter(moduleValue) {
  let current = moduleValue;

  for (let i = 0; i < 5; i++) {
    if (typeof current === "function") {
      return current;
    }

    if (current && typeof current.router === "function") {
      return current.router;
    }

    if (current && current.default) {
      current = current.default;
      continue;
    }

    break;
  }

  return current;
}

let chatbotRoutes = null;

try {
  const chatbotRoutesModule = require("./chatbot/chatbotRoutes");
  chatbotRoutes = resolveRouter(chatbotRoutesModule);

  console.log(
    "chatbotRoutes module keys:",
    Object.keys(chatbotRoutesModule || {})
  );
} catch (error) {
  console.error("Unable to load chatbot routes:", error);
}

// ============================================================
// DATABASE MODELS
// ============================================================

function unwrapModel(mod) {
  if (!mod) {
    return mod;
  }

  // Already a Sequelize model
  if (
    typeof mod.findAll === "function" ||
    typeof mod.findOne === "function" ||
    typeof mod.create === "function"
  ) {
    return mod;
  }

  // Wrapped as default export
  if (
    mod.default &&
    (
      typeof mod.default.findAll === "function" ||
      typeof mod.default.findOne === "function" ||
      typeof mod.default.create === "function"
    )
  ) {
    return mod.default;
  }

  return mod.default || mod;
}

const modelsModule = require("./models/index");

const sequelize =
  modelsModule.sequelize?.default ||
  modelsModule.sequelize ||
  require("./config/database");

const Office = unwrapModel(
  modelsModule.Office ||
  require("./models/Office")
);

const Division = unwrapModel(
  modelsModule.Division ||
  require("./models/Division")
);

const Report = unwrapModel(
  modelsModule.Report ||
  require("./models/Report")
);

const DashboardWorksheet = unwrapModel(
  modelsModule.DashboardWorksheet ||
  require("./models/DashboardWorksheet")
);

const User = unwrapModel(
  modelsModule.User ||
  require("./models/User")
);

const ActivityLog = unwrapModel(
  modelsModule.ActivityLog ||
  require("./models/ActivityLog")
);

const DashboardFeedback = unwrapModel(
  modelsModule.DashboardFeedback ||
  require("./models/DashboardFeedback")
);

const WebsiteFeedback = unwrapModel(
  modelsModule.WebsiteFeedback ||
  require("./models/WebsiteFeedback")
);

const ChatbotConversation = unwrapModel(
  modelsModule.ChatbotConversation ||
  require("./models/ChatbotConversation")
);

const {
  sendWelcomeEmail,
  generateSecurePassword,
} = require("./utils/emailService");

console.log(
  "models/index keys:",
  Object.keys(modelsModule || {})
);

console.log(
  "typeof sequelize.define:",
  typeof sequelize?.define
);

console.log(
  "typeof Office.findAll:",
  typeof Office?.findAll
);

console.log(
  "typeof Division.findAll:",
  typeof Division?.findAll
);

console.log("typeof cors:", typeof cors);

console.log(
  "typeof chatbotRoutes:",
  typeof chatbotRoutes
);

// ============================================================
// MIDDLEWARE
// ============================================================



const allowedOrigins = [
  "http://localhost:5173",
  "http://192.168.56.1:5173",
  "https://i-damag-portal.vercel.app",
  "https://idamag.vercel.app",
  process.env.FRONTEND_URL,
].filter(Boolean);

app.use((req, res, next) =>
  cors({
    origin(origin, callback) {
      console.log("Request origin:", origin);

      // A frontend and API deployed by this Vercel project share one host.
      // Preview deployment URLs change, so accept only this request's own host.
      const host = req.get("host");
      const sameDeployment = Boolean(host) && origin === `https://${host}`;
      if (!origin || sameDeployment || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }

      console.warn("Blocked CORS origin:", origin);

      return callback(
        new Error(`Not allowed by CORS: ${origin}`)
      );
    },

    methods: [
      "GET",
      "POST",
      "PUT",
      "PATCH",
      "DELETE",
      "OPTIONS",
    ],

    allowedHeaders: [
      "Content-Type",
      "Authorization",
      "x-user-id",
    ],
  })(req, res, next)
);


app.use(express.json());

// Mount chatbot only if the router loaded correctly.
// A chatbot bundling issue must not crash the rest of the API.
if (typeof chatbotRoutes === "function") {
  app.use("/api/chatbot", chatbotRoutes);

  console.log(
    "Chatbot routes loaded successfully."
  );
} else {
  console.warn(
    "Chatbot routes were not loaded. Other API routes will continue working."
  );
}

// ============================================================
// LOGGING HELPER
// ============================================================

const logActivity = async (
  userId,
  action,
  description,
  metadata = null,
  req = null
) => {
  try {
    let effectiveUserId = userId;
    let ipAddress = null;

    if (req) {
      ipAddress =
        req.headers["x-forwarded-for"] ||
        req.socket.remoteAddress ||
        req.ip;

      if (
        !effectiveUserId &&
        req.headers["x-user-id"]
      ) {
        const headerId = parseInt(
          req.headers["x-user-id"]
        );

        if (!isNaN(headerId)) {
          effectiveUserId = headerId;
        }
      }
    }

    await ActivityLog.create({
      userId: effectiveUserId,
      action,
      description,
      metadata,
      ipAddress,
    });
  } catch (error) {
    console.error("Logging Error:", error);
  }
};

// ============================================================
// AUTH
// ============================================================

app.post("/api/login", async (req, res) => {
  try {
    const username = String(req.body.username || "")
      .trim()
      .toLowerCase();
    const { password } = req.body;

    if (!username || !password) {
      return res.status(400).json({
        message: "Username and password are required",
      });
    }

    const user = await User.findOne({
      where: { username },
      include: ["office", "division"],
    });

    if (!user) {
      await logActivity(
        null,
        "LOGIN_ATTEMPT",
        `Failed login attempt for username: ${username}`,
        { username },
        req
      );

      return res.status(401).json({
        message: "Invalid username or password",
      });
    }

    let isMatch = false;

    if (
      user.password.startsWith("$2a$") ||
      user.password.startsWith("$2b$")
    ) {
      isMatch = await bcrypt.compare(
        password,
        user.password
      );
    } else {
      isMatch = user.password === password;
    }

    if (!isMatch) {
      await logActivity(
        user.id,
        "LOGIN_FAIL",
        `Incorrect password for ${user.username}`,
        null,
        req
      );

      return res.status(401).json({
        message: "Invalid username or password",
      });
    }

    if (!user.isActive) {
      if (user.requiresPasswordChange) {
        await user.update({
          isActive: true,
        });

        await logActivity(
          user.id,
          "ACTIVATE_USER",
          `Account activated on first login: ${user.username}`,
          null,
          req
        );
      } else {
        await logActivity(
          user.id,
          "LOGIN_BLOCKED",
          `Login blocked for inactive account: ${user.username}`,
          null,
          req
        );

        return res.status(403).json({
          message:
            "Account Pending Activation. Your registration is still awaiting approval from an administrator.",
        });
      }
    }

    await logActivity(
      user.id,
      "LOGIN_SUCCESS",
      `User logged in: ${user.username}`,
      null,
      req
    );

    const userResponse = user.toJSON();

    delete userResponse.password;

    res.json(userResponse);
  } catch (error) {
    res.status(500).json({
      error: error.message,
    });
  }
});


// ============================================================
// GOOGLE OAUTH TOKEN HELPER
// Temporary setup helper for obtaining a Google refresh token.
// Remove these routes after GOOGLE_REFRESH_TOKEN is saved in Vercel.
// ============================================================

function getGoogleOAuthClient() {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const redirectUri =
    process.env.GOOGLE_REDIRECT_URI ||
    "https://i-damag-portal.vercel.app/api/google/callback";

  if (!clientId || !clientSecret) {
    throw new Error(
      "GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must be configured in the server environment."
    );
  }

  return new google.auth.OAuth2(
    clientId,
    clientSecret,
    redirectUri
  );
}

app.get("/api/google/connect", (req, res) => {
  try {
    const oauth2Client = getGoogleOAuthClient();

    const authUrl = oauth2Client.generateAuthUrl({
      access_type: "offline",
      prompt: "consent",
      scope: [
        "https://www.googleapis.com/auth/spreadsheets.readonly",
      ],
    });

    return res.redirect(authUrl);
  } catch (error) {
    console.error("GOOGLE OAUTH CONNECT ERROR:", error);

    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
});

app.get("/api/google/callback", async (req, res) => {
  try {
    const code = String(req.query.code || "").trim();

    if (!code) {
      return res.status(400).send(
        "Google did not return an authorization code."
      );
    }

    const oauth2Client = getGoogleOAuthClient();
    const { tokens } = await oauth2Client.getToken(code);

    if (!tokens.refresh_token) {
      return res
        .status(400)
        .type("html")
        .send(`<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <title>I-DAMAG Google Authorization</title>
</head>
<body style="font-family:Arial,sans-serif;padding:40px;line-height:1.6">
  <h1>No refresh token was returned</h1>
  <p>
    Open <strong>/api/google/connect</strong> again and make sure you approve
    access. The route already requests <code>prompt=consent</code>.
  </p>
  <p>
    If the Google account previously authorized this OAuth client, revoke the
    I-DAMAG connection in your Google Account permissions and try again.
  </p>
</body>
</html>`);
    }

    // Intentionally do NOT log the refresh token to Vercel logs.
    // It is shown once in the browser so the administrator can copy it
    // directly into Vercel Environment Variables.
    const escapedToken = String(tokens.refresh_token)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");

    return res
      .status(200)
      .type("html")
      .send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>I-DAMAG Google Authorization</title>
  <style>
    body {
      font-family: Arial, Helvetica, sans-serif;
      background: #f5f7f6;
      color: #1f2937;
      margin: 0;
      padding: 32px;
    }
    main {
      max-width: 820px;
      margin: 30px auto;
      background: #fff;
      border: 1px solid #e5e7eb;
      border-radius: 14px;
      padding: 32px;
    }
    h1 { color: #176b3a; }
    code, textarea {
      width: 100%;
      box-sizing: border-box;
      font-family: Consolas, monospace;
    }
    textarea {
      min-height: 130px;
      padding: 12px;
      resize: vertical;
    }
    .warning {
      background: #fff8e1;
      border-left: 4px solid #d69e2e;
      padding: 12px 14px;
      margin: 18px 0;
    }
  </style>
</head>
<body>
  <main>
    <h1>Google authorization completed</h1>
    <p>
      Copy the refresh token below directly into Vercel as
      <strong>GOOGLE_REFRESH_TOKEN</strong>.
    </p>
    <div class="warning">
      Treat this token like a password. Do not send it in chat, email, screenshots,
      or source control. After saving it in Vercel and confirming the live Sheets
      reader works, remove these temporary OAuth helper routes.
    </div>
    <textarea readonly onclick="this.select()">${escapedToken}</textarea>
    <p>
      Also make sure Vercel contains <strong>GOOGLE_CLIENT_ID</strong>,
      <strong>GOOGLE_CLIENT_SECRET</strong>, and
      <strong>GOOGLE_REDIRECT_URI</strong>.
    </p>
  </main>
</body>
</html>`);
  } catch (error) {
    console.error(
      "GOOGLE OAUTH CALLBACK ERROR:",
      error?.message || error
    );

    return res
      .status(500)
      .type("html")
      .send(
        `<h1>Google authorization failed</h1><p>${String(
          error?.message || "Unknown OAuth error"
        )
          .replace(/&/g, "&amp;")
          .replace(/</g, "&lt;")
          .replace(/>/g, "&gt;")}</p>`
      );
  }
});


// ============================================================
// TEST CONNECTION
// ============================================================

app.get("/api/test", async (req, res) => {
  try {
    await sequelize.authenticate();

    res.json({
      success: true,
      message: "Backend is connected to Supabase PostgreSQL!",
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
});

// ============================================================
// OFFICES
// ============================================================

app.get("/api/offices", async (req, res) => {
  try {
    const offices = await Office.findAll({
      include: "divisions",
    });

    res.json(offices);
  } catch (error) {
    res.status(500).json({
      error: error.message,
    });
  }
});

app.post("/api/offices", async (req, res) => {
  try {
    const office = await Office.create(
      req.body
    );

    await logActivity(
      null,
      "ADD_OFFICE",
      `New office created: ${office.name}`,
      {
        officeId: office.id,
      },
      req
    );

    res.status(201).json(office);
  } catch (error) {
    res.status(400).json({
      error: error.message,
    });
  }
});

app.put(
  "/api/offices/:id",
  async (req, res) => {
    try {
      const { id } = req.params;

      const [updated] =
        await Office.update(
          req.body,
          {
            where: { id },
          }
        );

      if (updated) {
        const updatedOffice =
          await Office.findByPk(id);

        await logActivity(
          null,
          "EDIT_OFFICE",
          `Office updated: ${updatedOffice.name}`,
          {
            officeId: id,
          },
          req
        );

        return res
          .status(200)
          .json(updatedOffice);
      }

      throw new Error(
        "Office not found"
      );
    } catch (error) {
      res.status(500).json({
        error: error.message,
      });
    }
  }
);

app.delete(
  "/api/offices/:id",
  async (req, res) => {
    try {
      const { id } = req.params;

      const office =
        await Office.findByPk(id);

      const deleted =
        await Office.destroy({
          where: { id },
        });

      if (deleted) {
        await logActivity(
          null,
          "DELETE_OFFICE",
          `Office removed: ${
            office?.name || id
          }`,
          {
            deletedId: id,
          },
          req
        );

        return res
          .status(204)
          .send("Office deleted");
      }

      throw new Error(
        "Office not found"
      );
    } catch (error) {
      res.status(500).json({
        error: error.message,
      });
    }
  }
);

// ============================================================
// DIVISIONS
// ============================================================

app.get(
  "/api/divisions",
  async (req, res) => {
    try {
      const { officeId } = req.query;

      const filter = officeId
        ? {
            where: {
              officeId,
            },
          }
        : {};

      const divisions =
        await Division.findAll(filter);

      res.json(divisions);
    } catch (error) {
      res.status(500).json({
        error: error.message,
      });
    }
  }
);

app.post(
  "/api/divisions",
  async (req, res) => {
    try {
      const division =
        await Division.create(
          req.body
        );

      await logActivity(
        null,
        "ADD_SECTION",
        `New section created: ${division.name}`,
        {
          sectionId: division.id,
        },
        req
      );

      res.status(201).json(division);
    } catch (error) {
      res.status(400).json({
        error: error.message,
      });
    }
  }
);

app.put(
  "/api/divisions/:id",
  async (req, res) => {
    try {
      const { id } = req.params;

      const [updated] =
        await Division.update(
          req.body,
          {
            where: { id },
          }
        );

      if (updated) {
        const updatedDivision =
          await Division.findByPk(id);

        await logActivity(
          null,
          "EDIT_SECTION",
          `Section updated: ${updatedDivision.name}`,
          {
            sectionId: id,
          },
          req
        );

        return res
          .status(200)
          .json(updatedDivision);
      }

      throw new Error(
        "Division not found"
      );
    } catch (error) {
      res.status(500).json({
        error: error.message,
      });
    }
  }
);

app.delete(
  "/api/divisions/:id",
  async (req, res) => {
    try {
      const { id } = req.params;

      const division =
        await Division.findByPk(id);

      const deleted =
        await Division.destroy({
          where: { id },
        });

      if (deleted) {
        await logActivity(
          null,
          "DELETE_SECTION",
          `Section removed: ${
            division?.name || id
          }`,
          {
            deletedId: id,
          },
          req
        );

        return res
          .status(204)
          .send("Division deleted");
      }

      throw new Error(
        "Division not found"
      );
    } catch (error) {
      res.status(500).json({
        error: error.message,
      });
    }
  }
);

// ============================================================
// REPORTS
// ============================================================

app.get(
  "/api/reports",
  async (req, res) => {
    try {
      const {
        divisionId,
        officeId,
      } = req.query;

      let include = [
        {
          model: Division,
          as: "division",

          include: [
            {
              model: Office,
              as: "office",
            },
          ],
        },
      ];

      let where = {};

      if (divisionId) {
        where.divisionId =
          divisionId;
      }

      if (officeId) {
        include[0].where = {
          officeId,
        };
      }

      const reports =
        await Report.findAll({
          where,
          include,
        });

      res.json(reports);
    } catch (error) {
      res.status(500).json({
        error: error.message,
      });
    }
  }
);

// ============================================================
// CREATE REPORT
// ============================================================

app.post(
  "/api/reports",
  async (req, res) => {
    try {
      const {
        title,
        reportId,
        description,
        divisionId,
        sheetUrl,
      } = req.body;

      const report =
        await Report.create({
          title,
          reportId,
          description,
          divisionId,

          // Existing column
          sheetUrl:
            sheetUrl || null,
        });

      await logActivity(
        null,
        "ADD_REPORT",
        `New report added: ${title}`,
        {
          reportId: report.id,
        },
        req
      );

      res.status(201).json(report);
    } catch (error) {
      res.status(400).json({
        error: error.message,
      });
    }
  }
);

// ============================================================
// UPDATE REPORT
// ============================================================

app.put(
  "/api/reports/:id",
  async (req, res) => {
    try {
      const { id } = req.params;

      const [updated] =
        await Report.update(
          req.body,
          {
            where: { id },
          }
        );

      if (updated) {
        const updatedReport =
          await Report.findByPk(id);

        await logActivity(
          null,
          "EDIT_REPORT",
          `Report updated: ${updatedReport.title}`,
          {
            reportId: id,
          },
          req
        );

        return res
          .status(200)
          .json(updatedReport);
      }

      throw new Error(
        "Report not found"
      );
    } catch (error) {
      res.status(500).json({
        error: error.message,
      });
    }
  }
);

// ============================================================
// DELETE REPORT
// ============================================================

app.delete(
  "/api/reports/:id",
  async (req, res) => {
    try {
      const { id } = req.params;

      const report =
        await Report.findByPk(id);

      const deleted =
        await Report.destroy({
          where: { id },
        });

      if (deleted) {
        await logActivity(
          null,
          "DELETE_REPORT",
          `Report removed: ${
            report?.title || id
          }`,
          {
            deletedId: id,
          },
          req
        );

        return res
          .status(204)
          .send(
            "Report deleted"
          );
      }

      throw new Error(
        "Report not found"
      );
    } catch (error) {
      res.status(500).json({
        error: error.message,
      });
    }
  }
);

// ============================================================
// WORKSHEETS
// Uses your EXISTING database structure:
// reports.sheetUrl
//
// worksheets:
// worksheetId
// dashboardId
// worksheetName
// gid
// createdAt
// updatedAt
// ============================================================

// ============================================================
// GET WORKSHEETS
// GET /api/worksheets
// GET /api/worksheets?dashboardId=1
// ============================================================

app.get(
  "/api/worksheets",
  async (req, res) => {
    try {
      const { dashboardId } =
        req.query;

      const where = {};

      if (dashboardId) {
        where.dashboardId =
          Number(dashboardId);
      }

      const worksheets =
        await DashboardWorksheet.findAll({
          where,

          attributes: [
            "worksheetId",
            "dashboardId",
            "worksheetName",
            "gid",
            "createdAt",
            "updatedAt",
          ],

          order: [
            [
              "worksheetId",
              "ASC",
            ],
          ],
        });

      const dashboardIds = [
        ...new Set(
          worksheets.map(
            (worksheet) =>
              Number(
                worksheet.dashboardId
              )
          )
        ),
      ].filter(Number.isFinite);

      const reports =
        dashboardIds.length > 0
          ? await Report.findAll({
              where: {
                id: dashboardIds,
              },

              attributes: [
                "id",
                "title",
              ],
            })
          : [];

      const reportMap =
        new Map(
          reports.map((report) => [
            Number(report.id),
            report.title,
          ])
        );

      const results =
        worksheets.map(
          (worksheet) => {
            const row =
              worksheet.toJSON();

            return {
              ...row,

              dashboardName:
                reportMap.get(
                  Number(
                    row.dashboardId
                  )
                ) ||
                "Unknown Dashboard",
            };
          }
        );

      return res
        .status(200)
        .json(results);
    } catch (error) {
      console.error(
        "GET WORKSHEETS ERROR:",
        error
      );

      return res
        .status(500)
        .json({
          error: error.message,
        });
    }
  }
);

// ============================================================
// CREATE WORKSHEET(S)
// POST /api/worksheets
//
// Supports BOTH:
//
// 1. One worksheet:
//
// {
//   "dashboardId": 4,
//   "sheetUrl": "...",
//   "worksheetName": "Main",
//   "gid": "0"
// }
//
// 2. Multiple:
//
// {
//   "dashboardId": 4,
//   "sheetUrl": "...",
//   "worksheets": [
//      {
//        "worksheetName": "Main",
//        "gid": "0"
//      },
//      {
//        "worksheetName": "Members",
//        "gid": "1234"
//      }
//   ]
// }
// ============================================================

app.post(
  "/api/worksheets",
  async (req, res) => {
    const transaction =
      await sequelize.transaction();

    try {
      const {
        dashboardId,
        sheetUrl,
        worksheetName,
        gid,
        worksheets,
      } = req.body;

      // ------------------------------------------------------
      // VALIDATE DASHBOARD / REPORT
      // ------------------------------------------------------

      if (!dashboardId) {
        await transaction.rollback();

        return res
          .status(400)
          .json({
            message:
              "Please select a Power BI report.",
          });
      }

      const report =
        await Report.findByPk(
          Number(dashboardId),
          {
            transaction,
          }
        );

      if (!report) {
        await transaction.rollback();

        return res
          .status(404)
          .json({
            message:
              "The selected Power BI report could not be found.",
          });
      }

      // ------------------------------------------------------
      // SAVE PUBLISHED GOOGLE SHEET URL
      // INTO EXISTING reports.sheetUrl
      // ------------------------------------------------------

      if (
        sheetUrl &&
        String(
          sheetUrl
        ).trim()
      ) {
        await report.update(
          {
            sheetUrl:
              String(
                sheetUrl
              ).trim(),
          },
          {
            transaction,
          }
        );
      }

      // ------------------------------------------------------
      // MULTIPLE WORKSHEETS
      // ------------------------------------------------------

      if (
        Array.isArray(
          worksheets
        )
      ) {
        if (
          worksheets.length ===
          0
        ) {
          await transaction.rollback();

          return res
            .status(400)
            .json({
              message:
                "Please add at least one worksheet.",
            });
        }

        const rows = [];

        for (
          const worksheet of
          worksheets
        ) {
          const name =
            String(
              worksheet
                ?.worksheetName ||
                ""
            ).trim();

          const worksheetGid =
            String(
              worksheet?.gid ??
                ""
            ).trim();

          if (
            !name ||
            worksheetGid ===
              ""
          ) {
            await transaction.rollback();

            return res
              .status(400)
              .json({
                message:
                  "Every worksheet must have a Sheet/Page Name and GID.",
              });
          }

          rows.push({
            dashboardId:
              Number(
                dashboardId
              ),

            worksheetName:
              name,

            gid:
              worksheetGid,
          });
        }

        const created =
          await DashboardWorksheet.bulkCreate(
            rows,
            {
              transaction,
            }
          );

        await transaction.commit();

        await logActivity(
          null,
          "ADD_WORKSHEETS",
          `${created.length} worksheet(s) added to report: ${report.title}`,
          {
            dashboardId:
              report.id,

            reportTitle:
              report.title,

            worksheetCount:
              created.length,
          },
          req
        );

        return res
          .status(201)
          .json({
            message: `${created.length} worksheet(s) saved successfully.`,

            report: {
              id: report.id,

              title:
                report.title,

              sheetUrl:
                report.sheetUrl,
            },

            worksheets:
              created,
          });
      }

      // ------------------------------------------------------
      // SINGLE WORKSHEET
      // This matches your current frontend loop.
      // ------------------------------------------------------

      const cleanName =
        String(
          worksheetName || ""
        ).trim();

      const cleanGid =
        String(
          gid ?? ""
        ).trim();

      if (
        !cleanName ||
        cleanGid === ""
      ) {
        await transaction.rollback();

        return res
          .status(400)
          .json({
            message:
              "worksheetName and gid are required.",
          });
      }

      const createdWorksheet =
        await DashboardWorksheet.create(
          {
            dashboardId:
              Number(
                dashboardId
              ),

            worksheetName:
              cleanName,

            gid:
              cleanGid,
          },
          {
            transaction,
          }
        );

      await transaction.commit();

      await logActivity(
        null,
        "ADD_WORKSHEET",
        `Worksheet added: ${cleanName} to report: ${report.title}`,
        {
          worksheetId:
            createdWorksheet.worksheetId,

          dashboardId:
            report.id,

          reportTitle:
            report.title,

          gid:
            cleanGid,
        },
        req
      );

      return res
        .status(201)
        .json({
          message:
            "Worksheet saved successfully.",

          report: {
            id: report.id,

            title:
              report.title,

            sheetUrl:
              report.sheetUrl,
          },

          worksheet:
            createdWorksheet,
        });
    } catch (error) {
      try {
        if (
          !transaction.finished
        ) {
          await transaction.rollback();
        }
      } catch (
        rollbackError
      ) {
        console.error(
          "WORKSHEET TRANSACTION ROLLBACK ERROR:",
          rollbackError
        );
      }

      console.error(
        "POST WORKSHEET ERROR:",
        error
      );

      res.status(500).json({
        message:
          "Unable to save worksheet.",

        error:
          error.message,
      });
    }
  }
);

// ============================================================
// UPDATE WORKSHEET
// PUT /api/worksheets/:id
// ============================================================

app.put(
  "/api/worksheets/:id",
  async (req, res) => {
    try {
      const { id } =
        req.params;

      const {
        dashboardId,
        worksheetName,
        gid,
        sheetUrl,
      } = req.body;

      const worksheet =
        await DashboardWorksheet.findByPk(
          id
        );

      if (!worksheet) {
        return res
          .status(404)
          .json({
            message:
              "Worksheet not found.",
          });
      }

      // If report changes or Sheet URL
      // changes, update reports table too.
      const targetDashboardId =
        dashboardId !==
        undefined
          ? Number(
              dashboardId
            )
          : worksheet.dashboardId;

      const report =
        await Report.findByPk(
          targetDashboardId
        );

      if (!report) {
        return res
          .status(404)
          .json({
            message:
              "Associated Power BI report not found.",
          });
      }

      if (
        sheetUrl !==
          undefined &&
        String(
          sheetUrl
        ).trim()
      ) {
        await report.update({
          sheetUrl:
            String(
              sheetUrl
            ).trim(),
        });
      }

      await worksheet.update({
        dashboardId:
          targetDashboardId,

        worksheetName:
          worksheetName !==
          undefined
            ? String(
                worksheetName
              ).trim()
            : worksheet.worksheetName,

        gid:
          gid !== undefined
            ? String(
                gid
              ).trim()
            : worksheet.gid,
      });

      await logActivity(
        null,
        "EDIT_WORKSHEET",
        `Worksheet updated: ${worksheet.worksheetName}`,
        {
          worksheetId:
            worksheet.worksheetId,

          dashboardId:
            worksheet.dashboardId,
        },
        req
      );

      res.json({
        message:
          "Worksheet updated successfully.",

        worksheet,

        sheetUrl:
          report.sheetUrl,
      });
    } catch (error) {
      console.error(
        "UPDATE WORKSHEET ERROR:",
        error
      );

      res.status(500).json({
        error:
          error.message,
      });
    }
  }
);

// ============================================================
// DELETE WORKSHEET
// DELETE /api/worksheets/:id
// ============================================================

app.delete(
  "/api/worksheets/:id",
  async (req, res) => {
    try {
      const { id } =
        req.params;

      const worksheet =
        await DashboardWorksheet.findByPk(
          id
        );

      if (!worksheet) {
        return res
          .status(404)
          .json({
            message:
              "Worksheet not found.",
          });
      }

      const worksheetName =
        worksheet.worksheetName;

      const dashboardId =
        worksheet.dashboardId;

      await worksheet.destroy();

      await logActivity(
        null,
        "DELETE_WORKSHEET",
        `Worksheet removed: ${worksheetName}`,
        {
          worksheetId: id,
          dashboardId,
        },
        req
      );

      res.status(200).json({
        message:
          "Worksheet deleted successfully.",
      });
    } catch (error) {
      console.error(
        "DELETE WORKSHEET ERROR:",
        error
      );

      res.status(500).json({
        error:
          error.message,
      });
    }
  }
);

// ============================================================
// USERS
// ============================================================

app.get(
  "/api/users",
  async (req, res) => {
    try {
      const users =
        await User.findAll({
          include: [
            "office",
            "division",
          ],
        });

      res.json(users);
    } catch (error) {
      res.status(500).json({
        error: error.message,
      });
    }
  }
);

app.post(
  "/api/users",
  async (req, res) => {
    try {
      const {
        officeId,
        divisionId,
      } = req.body;

      const email = typeof req.body.email === "string"
        ? req.body.email.trim().toLowerCase()
        : "";
      req.body.email = email || null;

      let username = typeof req.body.username === "string"
        ? req.body.username.trim().toLowerCase()
        : "";
      const isAdminCreated = !req.body.password;

      if (isAdminCreated && !username) {
        const base = "staff"
          .replace(/[^a-z0-9._-]/g, "")
          .slice(0, 32) || "staff";
        username = base;
        let suffix = 2;
        while (await User.findOne({ where: { username } })) {
          username = `${base}${suffix}`;
          suffix += 1;
        }
      }

      if (!username || username.length < 3 || username.length > 40 || !/^[a-z0-9._@-]+$/.test(username)) {
        return res.status(400).json({
          message: "Username must be 3 to 40 characters and use only letters, numbers, dots, underscores, hyphens, or @.",
        });
      }

      const duplicateUsername = await User.findOne({ where: { username } });
      if (duplicateUsername) {
        return res.status(409).json({
          message: "That username is already in use. Please choose another.",
        });
      }

      req.body.username = username;
      if (!req.body.email) delete req.body.email;

      const division =
        await Division.findByPk(
          divisionId
        );

      if (
        !division ||
        division.officeId !==
          parseInt(officeId)
      ) {
        return res
          .status(400)
          .json({
            message:
              "Invalid data integrity: The selected division does not belong to the selected office.",
          });
      }

      let plainPassword =
        req.body.password;

      if (!plainPassword) {
        plainPassword =
          generateSecurePassword();

        req.body.requiresPasswordChange =
          true;

      }

      const salt =
        await bcrypt.genSalt(
          10
        );

      req.body.password =
        await bcrypt.hash(
          plainPassword,
          salt
        );

      const user =
        await User.create(
          req.body
        );

      if (isAdminCreated) {
        await logActivity(
          null,
          "ADD_USER",
          `Admin added new user: ${user.username}`,
          {
            userId: user.id,
          },
          req
        );

        if (user.email) {
          await sendWelcomeEmail(
            user.email,
            plainPassword,
            user.username
          );
        }
      } else {
        await logActivity(
          user.id,
          "REGISTRATION",
          `New user self-registered: ${user.username}`,
          null,
          req
        );
      }

      const userResponse =
        user.toJSON();

      delete userResponse.password;
      if (isAdminCreated && !user.email) {
        userResponse.temporaryPassword = plainPassword;
      }

      res
        .status(201)
        .json(userResponse);
    } catch (error) {
      if (error.name === "SequelizeUniqueConstraintError") {
        return res.status(409).json({
          message: "That username is already in use. Please choose another.",
        });
      }
      res.status(400).json({
        message: error.message,
      });
    }
  }
);

app.put(
  "/api/users/:id",
  async (req, res) => {
    try {
      const { id } =
        req.params;

      const {
        officeId,
        divisionId,
      } = req.body;

      if (
        officeId &&
        divisionId
      ) {
        const division =
          await Division.findByPk(
            divisionId
          );

        if (
          !division ||
          division.officeId !==
            parseInt(
              officeId
            )
        ) {
          return res
            .status(400)
            .json({
              message:
                "Invalid data integrity: The selected division does not belong to the selected office.",
            });
        }
      }

      if (req.body.password) {
        if (
          !req.body.password.startsWith(
            "$2a$"
          ) &&
          !req.body.password.startsWith(
            "$2b$"
          )
        ) {
          const salt =
            await bcrypt.genSalt(
              10
            );

          req.body.password =
            await bcrypt.hash(
              req.body.password,
              salt
            );
        }
      }

      const [updated] =
        await User.update(
          req.body,
          {
            where: { id },
          }
        );

      if (updated) {
        const updatedUser =
          await User.findByPk(
            id,
            {
              include: [
                "office",
                "division",
              ],
            }
          );

        await logActivity(
          null,
          "EDIT_USER",
          `User details updated for: ${updatedUser.email}`,
          {
            userId: id,
          },
          req
        );

        const userResponse =
          updatedUser.toJSON();

        delete userResponse.password;

        return res
          .status(200)
          .json(userResponse);
      }

      throw new Error(
        "User not found"
      );
    } catch (error) {
      res.status(500).json({
        error:
          error.message,
      });
    }
  }
);

app.delete(
  "/api/users/:id",
  async (req, res) => {
    try {
      const { id } =
        req.params;

      const user =
        await User.findByPk(id);

      const deleted =
        await User.destroy({
          where: { id },
        });

      if (deleted) {
        await logActivity(
          null,
          "REMOVE_USER",
          `User removed: ${
            user?.email || id
          }`,
          {
            deletedId: id,
          },
          req
        );

        return res
          .status(204)
          .send(
            "User deleted"
          );
      }

      throw new Error(
        "User not found"
      );
    } catch (error) {
      res.status(500).json({
        error:
          error.message,
      });
    }
  }
);

app.patch(
  "/api/users/:id/status",
  async (req, res) => {
    try {
      const { id } =
        req.params;

      const { isActive } =
        req.body;

      const [updated] =
        await User.update(
          {
            isActive,
          },
          {
            where: { id },
          }
        );

      if (updated) {
        const updatedUser =
          await User.findByPk(
            id,
            {
              include: [
                "office",
                "division",
              ],
            }
          );

        await logActivity(
          null,
          isActive
            ? "ACTIVATE_USER"
            : "DEACTIVATE_USER",
          `${
            isActive
              ? "Activated"
              : "Deactivated"
          } user: ${updatedUser.email}`,
          {
            targetId: id,
          },
          req
        );

        const userResponse =
          updatedUser.toJSON();

        delete userResponse.password;

        return res
          .status(200)
          .json(userResponse);
      }

      throw new Error(
        "User not found"
      );
    } catch (error) {
      res.status(500).json({
        error:
          error.message,
      });
    }
  }
);

app.put(
  "/api/users/:id/password",
  async (req, res) => {
    try {
      const { id } =
        req.params;

      const {
        currentPassword,
        newPassword,
      } = req.body;

      const user =
        await User.findByPk(id);

      if (!user) {
        return res
          .status(404)
          .json({
            message:
              "User not found",
          });
      }

      let isMatch = false;

      if (
        user.password.startsWith(
          "$2a$"
        ) ||
        user.password.startsWith(
          "$2b$"
        )
      ) {
        isMatch =
          await bcrypt.compare(
            currentPassword,
            user.password
          );
      } else {
        isMatch =
          user.password ===
          currentPassword;
      }

      if (!isMatch) {
        return res
          .status(401)
          .json({
            message:
              "Incorrect current password",
          });
      }

      const salt =
        await bcrypt.genSalt(
          10
        );

      const hashedPassword =
        await bcrypt.hash(
          newPassword,
          salt
        );

      await User.update(
        {
          password:
            hashedPassword,

          requiresPasswordChange:
            false,
        },
        {
          where: { id },
        }
      );

      await logActivity(
        id,
        "CHANGE_PASSWORD",
        `User changed password: ${user.email}`,
        null,
        req
      );

      res.status(200).json({
        message:
          "Password updated successfully",
      });
    } catch (error) {
      res.status(500).json({
        error:
          error.message,
      });
    }
  }
);

// ============================================================
// LOGOUT
// ============================================================

app.post(
  "/api/logout",
  async (req, res) => {
    const {
      userId,
      email,
    } = req.body;

    await logActivity(
      userId,
      "LOGOUT",
      `User logged out: ${email}`,
      null,
      req
    );

    res.status(200).json({
      message:
        "Logout logged",
    });
  }
);

// ============================================================
// ACTIVITY LOGS
// ============================================================

app.get(
  "/api/activity-logs",
  async (req, res) => {
    try {
      const page =
        parseInt(
          req.query.page
        ) || 1;

      const limit =
        parseInt(
          req.query.limit
        ) || 10;

      const offset =
        (page - 1) *
        limit;

      const {
        count,
        rows,
      } =
        await ActivityLog.findAndCountAll(
          {
            include: [
              {
                model: User,
                as: "user",

                attributes: [
                  "firstName",
                  "lastName",
                  "email",
                ],
              },
            ],

            order: [
              [
                "createdAt",
                "DESC",
              ],
            ],

            limit,
            offset,
          }
        );

      res.json({
        logs: rows,

        totalPages:
          Math.ceil(
            count / limit
          ),

        currentPage:
          page,

        totalCount:
          count,
      });
    } catch (error) {
      res.status(500).json({
        error:
          error.message,
      });
    }
  }
);


// ============================================================
// DASHBOARD FEEDBACK
// ============================================================

// ------------------------------------------------------------
// GET ALL DASHBOARD FEEDBACK
// GET /api/dashboard-feedback
// ------------------------------------------------------------

app.get("/api/dashboard-feedback", async (req, res) => {
  try {
    const feedback = await DashboardFeedback.findAll({
      order: [["created_at", "DESC"]],
    });

    res.status(200).json(feedback);
  } catch (error) {
    console.error("GET DASHBOARD FEEDBACK ERROR:", error);

    res.status(500).json({
      message: "Unable to load dashboard feedback.",
      error: error.message,
    });
  }
});


// ------------------------------------------------------------
// CREATE DASHBOARD FEEDBACK
// POST /api/dashboard-feedback
// ------------------------------------------------------------

const GOOGLE_FEEDBACK_FORM_ACTION_URL =
  "https://docs.google.com/forms/d/e/1FAIpQLSfWsUQEep8NK39vhUnIdxUT1MkGUI7NMi-17t2O96tEpcToIg/formResponse";

const GOOGLE_FEEDBACK_ENTRY_IDS = {
  name: "entry.911567496",
  email: "entry.1974072567",
  dashboardName: "entry.1547865169",
  userInterface: "entry.2145959113",
  userExperience: "entry.1243671929",
  dataCompleteness: "entry.181596178",
  dataAccuracy: "entry.1601095705",
  accessibility: "entry.1847836371",
  additionalComments: "entry.470097147",
};

app.post("/api/submit-dashboard-feedback", async (req, res) => {
  try {
    const {
      fullName,
      email,
      dashboardName,
      userInterface,
      userExperience,
      dataCompleteness,
      dataAccuracy,
      accessibility,
      additionalComments,
    } = req.body;

    // Dashboard is required
    if (!dashboardName || !String(dashboardName).trim()) {
      return res.status(400).json({
        message: "Dashboard name is required.",
      });
    }

    // Convert ratings to numbers
    const ratings = {
      userInterface: Number(userInterface),
      userExperience: Number(userExperience),
      dataCompleteness: Number(dataCompleteness),
      dataAccuracy: Number(dataAccuracy),
      accessibility: Number(accessibility),
    };

    // Validate ratings
    for (const [field, value] of Object.entries(ratings)) {
      if (
        !Number.isInteger(value) ||
        value < 1 ||
        value > 5
      ) {
        return res.status(400).json({
          message: `${field} must be a rating from 1 to 5.`,
        });
      }
    }

      const googleFormBody = new URLSearchParams({
        [GOOGLE_FEEDBACK_ENTRY_IDS.name]:
          fullName && String(fullName).trim() ? String(fullName).trim() : "",
        [GOOGLE_FEEDBACK_ENTRY_IDS.email]:
          email && String(email).trim() ? String(email).trim() : "",
        [GOOGLE_FEEDBACK_ENTRY_IDS.dashboardName]: String(dashboardName).trim(),
        [GOOGLE_FEEDBACK_ENTRY_IDS.userInterface]: String(ratings.userInterface),
        [GOOGLE_FEEDBACK_ENTRY_IDS.userExperience]: String(ratings.userExperience),
        [GOOGLE_FEEDBACK_ENTRY_IDS.dataCompleteness]: String(ratings.dataCompleteness),
        [GOOGLE_FEEDBACK_ENTRY_IDS.dataAccuracy]: String(ratings.dataAccuracy),
        [GOOGLE_FEEDBACK_ENTRY_IDS.accessibility]: String(ratings.accessibility),
        [GOOGLE_FEEDBACK_ENTRY_IDS.additionalComments]:
          additionalComments && String(additionalComments).trim()
            ? String(additionalComments).trim()
            : "",
      });

      const googleResponse = await fetch(GOOGLE_FEEDBACK_FORM_ACTION_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
        },
        body: googleFormBody,
        redirect: "follow",
        signal: AbortSignal.timeout(8000),
      });

      if (!googleResponse.ok) {
        return res.status(502).json({ message: "Google Forms could not accept the feedback. Please try again later." });
      }
      // onFormSubmit saves the response through /api/dashboard-feedback.
      // Do not insert here: doing so would create a second database record.
      return res.status(200).json({ message: "Feedback sent to Google Forms.", googleFormsSubmitted: true });
  } catch (error) {
    console.error("SUBMIT FEEDBACK TO GOOGLE ERROR:", error);
    return res.status(502).json({ message: "Could not confirm submission to Google Forms. Check whether your feedback arrived before submitting again." });
  }
});

app.post("/api/dashboard-feedback", async (req, res) => {
  try {
    const {
      fullName,
      email,
      dashboardName,
      userInterface,
      userExperience,
      dataCompleteness,
      dataAccuracy,
      accessibility,
      additionalComments,
    } = req.body;

    // Dashboard is required
    if (!dashboardName || !String(dashboardName).trim()) {
      return res.status(400).json({
        message: "Dashboard name is required.",
      });
    }

    // Convert ratings to numbers
    const ratings = {
      userInterface: Number(userInterface),
      userExperience: Number(userExperience),
      dataCompleteness: Number(dataCompleteness),
      dataAccuracy: Number(dataAccuracy),
      accessibility: Number(accessibility),
    };

    // Validate ratings
    for (const [field, value] of Object.entries(ratings)) {
      if (
        !Number.isInteger(value) ||
        value < 1 ||
        value > 5
      ) {
        return res.status(400).json({
          message: `${field} must be a rating from 1 to 5.`,
        });
      }
    }

    const feedback = await DashboardFeedback.create({
      fullName:
        fullName && String(fullName).trim()
          ? String(fullName).trim()
          : null,

      email:
        email && String(email).trim()
          ? String(email).trim()
          : null,

      dashboardName: String(dashboardName).trim(),

      userInterface: ratings.userInterface,
      userExperience: ratings.userExperience,
      dataCompleteness: ratings.dataCompleteness,
      dataAccuracy: ratings.dataAccuracy,
      accessibility: ratings.accessibility,

      additionalComments:
        additionalComments && String(additionalComments).trim()
          ? String(additionalComments).trim()
          : null,
    });

    // Save only: Google Forms already forwards here through onFormSubmit.
    // Forwarding back to the form would trigger an endless submission loop.
    res.status(201).json({
      message: "Dashboard feedback submitted successfully.",
      feedback,
    });
  } catch (error) {
    console.error("CREATE DASHBOARD FEEDBACK ERROR:", error);

    res.status(500).json({
      message: "Unable to submit dashboard feedback.",
      error: error.message,
    });
  }
});


// ============================================================
// WEBSITE FEEDBACK
// ============================================================

app.get("/api/website-feedback", async (req, res) => {
  try {
    const feedback = await WebsiteFeedback.findAll({
      order: [["created_at", "DESC"]],
    });

    res.status(200).json(feedback);
  } catch (error) {
    console.error("GET WEBSITE FEEDBACK ERROR:", error);

    res.status(500).json({
      message: "Unable to load website feedback.",
      error: error.message,
    });
  }
});

app.post("/api/website-feedback", async (req, res) => {
  try {
    const { websiteSuggestion } = req.body;

    if (
      !websiteSuggestion ||
      !String(websiteSuggestion).trim()
    ) {
      return res.status(400).json({
        message: "Website suggestion is required.",
      });
    }

    const feedback = await WebsiteFeedback.create({
      websiteSuggestion:
        String(websiteSuggestion).trim(),
    });

    return res.status(201).json({
      success: true,
      message: "Website feedback submitted successfully.",
      feedback,
    });
  } catch (error) {
    console.error("WEBSITE FEEDBACK ERROR:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to save website feedback.",
      error: error.message,
    });
  }
});


// ============================================================
// FEEDBACK MANAGEMENT API ALIASES
// Used by the Admin Feedback Management page
// ============================================================

app.get("/api/feedback/dashboard", async (req, res) => {
  try {
    const [rows] = await sequelize.query(`
      SELECT
        id,
        dashboard_name,
        user_interface,
        user_experience,
        data_completeness,
        data_accuracy,
        accessibility,
        additional_comments,
        full_name,
        email,
        created_at
      FROM dashboard_feedback
      ORDER BY created_at DESC
    `);

    res.status(200).json(rows);

  } catch (error) {
    console.error(
      "GET FEEDBACK MANAGEMENT DASHBOARD ERROR:",
      error
    );

    res.status(500).json({
      message:
        "Unable to load dashboard feedback.",

      error:
        error.message,
    });
  }
});

app.get("/api/feedback/website", async (req, res) => {
  try {
    const [rows] = await sequelize.query(`
      SELECT
        id,
        website_suggestion,
        created_at
      FROM website_feedback
      ORDER BY created_at DESC
    `);

    res.status(200).json(rows);
  } catch (error) {
    console.error("GET FEEDBACK MANAGEMENT WEBSITE ERROR:", error);

    res.status(500).json({
      message: "Unable to load website feedback.",
      error: error.message,
    });
  }
});

// ============================================================
// ROOT
// ============================================================

app.get("/", (req, res) => {
  res.send(
    "DA-RFO I Office Report Management System API is running..."
  );
});

// ============================================================
// DATABASE INITIALIZATION
// ============================================================

const initializeDatabase =
  async () => {
    try {
      await sequelize.authenticate();

      /**
       * Create the chatbot conversation-state table if it does
       * not exist yet.
       *
       * We sync ONLY this model. Existing application tables are
       * not altered.
       */
      await ChatbotConversation.sync();

      console.log(
        "Chatbot conversation storage ready."
      );

      console.log(
        "Database connected successfully."
      );

      console.log(
        "Database ready."
      );
    } catch (error) {
      console.error(
        "Unable to connect to the database:",
        error
      );

      throw error;
    }
  };

// ============================================================
// LOCAL DEVELOPMENT
// ============================================================

const startServer = async () => {
  try {
    await initializeDatabase();

    app.listen(
      PORT,
      "0.0.0.0",
      () => {
        console.log(
          `Server running on port ${PORT}`
        );
      }
    );
  } catch (error) {
    console.error(
      "Server startup failed:",
      error
    );

    process.exit(1);
  }
};

/**
 * ============================================================
 * RUNTIME BOOTSTRAP
 * ============================================================
 *
 * Local / traditional Node hosting:
 *   - Start the HTTP server ourselves with app.listen().
 *
 * Vercel Functions / Vercel Services:
 *   - DO NOT call app.listen().
 *   - Vercel imports and invokes the exported Express app.
 *
 * VERCEL is automatically provided by Vercel during deployment.
 */
if (!process.env.VERCEL) {
  startServer();
}

module.exports = app;
   
