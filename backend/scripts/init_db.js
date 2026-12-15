
require("dotenv").config();

const bcrypt = require("bcryptjs");

const {
  sequelize,
  Office,
  Division,
  User,
} = require("../models/index");

const officesData = [
  { name: "Administrative and Finance Division", acronym: "AFD" },
  { name: "Field Operations Division", acronym: "FOD" },
  { name: "Planning, Monitoring & Evaluation Division", acronym: "PMED" },
  { name: "Agribusiness and Marketing Assistance Division", acronym: "AMAD" },
  { name: "Integrated Laboratories Division", acronym: "ILD" },
  { name: "Regional Agricultural Engineering Division", acronym: "RAED" },
  { name: "Regulatory Division", acronym: "Regulatory" },
  { name: "Research Division", acronym: "Research" },
  { name: "Philippine Rural Development Project", acronym: "PRDP" },
];

const initDB = async () => {
  try {
    await sequelize.authenticate();

    console.log("PostgreSQL connection successful.");

    // Require explicit permission before initializing.
    if (process.env.ALLOW_DB_INIT !== "true") {
      console.log("Database connection verified.");
      console.log("Initialization skipped for safety.");
      return;
    }

    // Create missing tables without altering existing tables.
    await sequelize.sync({
      force: false,
      alter: false,
    });

    console.log("Database tables synchronized.");

    await sequelize.transaction(async (transaction) => {
      // Seed offices without overwriting existing records.
      for (const officeData of officesData) {
        const [office, created] = await Office.findOrCreate({
          where: {
            acronym: officeData.acronym,
          },
          defaults: officeData,
          transaction,
        });

        if (created) {
          console.log(`Created office: ${office.name}`);
        }
      }

      const pmed = await Office.findOne({
        where: { acronym: "PMED" },
        transaction,
      });

      if (!pmed) {
        throw new Error("PMED office was not found.");
      }

      const [ims] = await Division.findOrCreate({
        where: {
          name: "IMS",
          officeId: pmed.id,
        },
        transaction,
      });

      // Optional initial account.
      const username = process.env.SEED_USERNAME
        ?.trim()
        .toLowerCase();

      const password = process.env.SEED_PASSWORD;

      if (!username && !password) {
        console.log("Optional account creation skipped.");
        return;
      }

      if (
        !username ||
        !/^[a-z0-9._-]{3,40}$/.test(username) ||
        !password ||
        password.length < 8 ||
        Buffer.byteLength(password, "utf8") > 72 ||
        !/[A-Z]/.test(password) ||
        !/[a-z]/.test(password) ||
        !/[0-9]/.test(password) ||
        !/[^a-zA-Z0-9]/.test(password)
      ) {
        throw new Error("Invalid seed account credentials.");
      }

      const existingUser = await User.findOne({
        where: { username },
        transaction,
      });

      if (existingUser) {
        console.log("Seed account already exists.");
        return;
      }

      const hashedPassword = await bcrypt.hash(password, 12);

      await User.create(
        {
          firstName: "IMS",
          lastName: "Staff",
          username,
          password: hashedPassword,
          role: "Staff",
          isActive: false,
          requiresPasswordChange: true,
          officeId: pmed.id,
          divisionId: ims.id,
        },
        { transaction }
      );

      console.log("Initial Staff account created.");
    });

    console.log("Database initialization complete.");
  } catch (error) {
    console.error(
      "Database initialization failed:",
      error.message
    );

    process.exitCode = 1;
  } finally {
    await sequelize.close();
  }
};

initDB();
