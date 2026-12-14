const express = require("express");
const bcrypt = require("bcryptjs");
const { randomInt } = require("crypto");
const jwt = require("jsonwebtoken");
const User = require("../models/User");
const GoShortyUser = require("../models/GoShortyUser");
const { verifyJWT, authorizeRoles } = require("../middlewares/auth");
const { normalizeCaseFields } = require("../utils/normalizeCase");
const { parseCardLast4 } = require("../utils/normalizeCardLast4");
const router = express.Router();

function getCookieOptions(req) {
  const isProduction = process.env.NODE_ENV === "production";

  const isHTTPS = req.secure || req.headers["x-forwarded-proto"] === "https";
  const secureFlag = isProduction ? isHTTPS : false;

  return {
    httpOnly: true, 
    secure: secureFlag, 
    sameSite: "lax", 
    path: "/",
  };
}

router.post(
  "/register",
  verifyJWT,
  authorizeRoles("Super Admin", "Sub Admin"),
  async (req, res, next) => {
    try {
      /*
       * Names and address lines arrive title cased ("jane doe" -> "Jane Doe"),
       * the postcode and driving licence arrive uppercased, and catalog values
       * such as make/model are left exactly as they were typed.
       */
      const {
        fullName,
        email,
        password,
        role,
        expiresAt,
        durationDays,
        dateOfBirth,
        gender,
        drivingLicenceNumber,
        address,
        phone,
        lastFourDigits,
        project,
      } = normalizeCaseFields(req.body || {});

      // Omitted project preserves the existing Cuvva API contract.
      if (project !== undefined && project !== "cuvva" && project !== "goshorty") {
        return res.status(400).json({ message: "Invalid project selection." });
      }
      const isGoShorty = project === "goshorty";
      if (isGoShorty && req.user.role !== "Super Admin") {
        return res.status(403).json({ message: "Only a Super Admin may create GoShorty users." });
      }
      if (isGoShorty && !["Customer", "Sub Admin"].includes(role)) {
        return res.status(400).json({ message: "Invalid GoShorty account role." });
      }
      if (isGoShorty && (typeof fullName !== "string" || !fullName.trim() || typeof email !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()))) {
        return res.status(400).json({ message: "A valid name and email are required." });
      }
      // Never use Cuvva’s legacy fallback password for new GoShorty records.
      // Prevent the legacy save hook from mistaking supplied text for a hash.
      if (isGoShorty && (typeof password !== "string" || password.trim().length < 6 || Buffer.byteLength(password, "utf8") > 72 || password.startsWith("$2"))) {
        return res.status(400).json({ message: "Provide a password of at least 6 characters and no more than 72 UTF-8 bytes." });
      }
      if (isGoShorty && role === "Customer") {
        const validDate = typeof dateOfBirth === "string" && /^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth) &&
          !Number.isNaN(Date.parse(dateOfBirth)) && new Date(dateOfBirth).toISOString().slice(0, 10) === dateOfBirth;
        if (!validDate || !["Male", "Female", "Other", "Prefer not to say"].includes(gender) ||
            typeof drivingLicenceNumber !== "string" || !drivingLicenceNumber.trim() ||
            !address || typeof address !== "object" || Array.isArray(address) ||
            ["line1", "city", "postcode"].some(field => typeof address[field] !== "string" || !address[field].trim()) ||
            ["line2", "county"].some(field => address[field] != null && typeof address[field] !== "string") ||
            (phone != null && typeof phone !== "string")) {
          return res.status(400).json({ message: "Enter valid customer details and address." });
        }
      }
      if (isGoShorty && durationDays != null && durationDays !== "" &&
          (!/^\d+$/.test(String(durationDays)) || !Number.isSafeInteger(Number(durationDays)) || Number(durationDays) < 1 || Number(durationDays) > 36500)) {
        return res.status(400).json({ message: "Duration must be a positive whole number of days." });
      }
      if (isGoShorty && expiresAt && Number.isNaN(new Date(expiresAt).getTime())) {
        return res.status(400).json({ message: "Invalid expiry date." });
      }
      const AccountModel = isGoShorty ? GoShortyUser : User;
      if (isGoShorty) await GoShortyUser.init();

      if (role === "Super Admin") {
        return res.status(400).json({
          message:
            "Registration Rejected: A Super Admin cannot be created via endpoints.",
        });
      }

      if (req.user.role === "Sub Admin" && role !== "Customer") {
        return res.status(403).json({
          message:
            "Forbidden: As a Sub Admin, you are exclusively permitted to register 'Customer' accounts.",
        });
      }

      if (!fullName || !email || !role) {
        return res
          .status(400)
          .json({ message: "All registration fields are required" });
      }

      // Optional at customer creation: blank is allowed, anything else must be
      // exactly four digits. When provided it is stored on the customer so the
      // Create Policy screen can pre-fill the payment card field.
      let parsedCardLast4 = { ok: true, value: null };

      if (role === "Customer") {
        if (!dateOfBirth) {
          return res.status(400).json({
            message: "Date of birth is required for Customer accounts.",
          });
        }
        if (!gender) {
          return res
            .status(400)
            .json({ message: "Gender is required for Customer accounts." });
        }
        if (!drivingLicenceNumber?.trim()) {
          return res.status(400).json({
            message:
              "Driving licence number is required for Customer accounts.",
          });
        }
        const missingAddressFields = ["line1", "city", "postcode"].filter(
          (field) => !address?.[field]?.trim(),
        );
        if (missingAddressFields.length) {
          return res.status(400).json({
            message: `Customer address is incomplete. Required: ${missingAddressFields.join(", ")}.`,
          });
        }

        parsedCardLast4 = parseCardLast4(lastFourDigits);
        if (!parsedCardLast4.ok) {
          return res.status(400).json({ message: parsedCardLast4.message });
        }
      }

      const userExists = await AccountModel.findOne({ email: isGoShorty ? email.toLowerCase().trim() : email.toLowerCase() });
      if (userExists) {
        return res
          .status(400)
          .json({ message: "User already exists with this email" });
      }

      const normalizedLicence = String(drivingLicenceNumber || "")
        .trim()
        .toUpperCase();
      if (
        role === "Customer" &&
        (await AccountModel.findOne({
          role: "Customer",
          drivingLicenceNumber: normalizedLicence,
        })
          .collation({ locale: "en", strength: 2 })
          .select("_id"))
      ) {
        return res.status(400).json({
          message: "A customer already exists with this driving licence number.",
        });
      }

      const plainPassword = password || "Cuvva@123";

      let calculatedExpiry = null;
      if (durationDays) {
        calculatedExpiry = new Date();
        calculatedExpiry.setDate(
          calculatedExpiry.getDate() + parseInt(durationDays),
        );
      } else if (expiresAt) {
        calculatedExpiry = new Date(expiresAt);
      }

      const newUser = new AccountModel({
        fullName,
        email: email.toLowerCase(),
        password: plainPassword,
        role,
        status: "Active",
        createdBy: req.user._id,
        expiresAt: calculatedExpiry,
        dateOfBirth: role === "Customer" ? dateOfBirth : undefined,
        gender: role === "Customer" ? gender : undefined,
        drivingLicenceNumber:
          role === "Customer" ? normalizedLicence : undefined,
        // Mobile number captured at creation so it appears on the policy
        // certificate, the emailed PDF and the customer's own profile screen.
        phone:
          role === "Customer" && typeof phone === "string" && phone.trim()
            ? phone.trim()
            : undefined,
        // Optional last four digits of the customer's payment card. Used to
        // pre-fill (and then update) the payment field on Create Policy.
        lastFourDigits:
          role === "Customer" ? parsedCardLast4.value || undefined : undefined,
        address:
          role === "Customer"
            ? {
                line1: address.line1.trim(),
                line2: address.line2?.trim() || "",
                city: address.city.trim(),
                county: address.county?.trim() || "",
                postcode: address.postcode.trim().toUpperCase(),
                // Country is fixed platform-wide; never taken from the client.
                country: "GB",
              }
            : undefined,
      });

      if (isGoShorty && role === "Customer") {
        // A unique index handles concurrent collisions; never assign or modify legacy records.
        let saved = false;
        for (let attempt = 0; attempt < 30; attempt++) {
          newUser.clientReference = `${String(randomInt(100000000)).padStart(8, "0")}/001`;
          try { await newUser.save(); saved = true; break; }
          catch (error) { if (error.code !== 11000 || !error.keyPattern?.clientReference) throw error; }
        }
        if (!saved) return res.status(503).json({ message: "Unable to allocate a client reference; retry." });
      } else await newUser.save();

      res.status(201).json({
        success: true,
        message: isGoShorty
          ? `GoShorty ${role} account created.`
          : `${role} account registered successfully by ${req.user.role}.`,
        user: {
          id: newUser._id,
          fullName: newUser.fullName,
          email: newUser.email,
          role: newUser.role,
          expiresAt: newUser.expiresAt,
          lastFourDigits: newUser.lastFourDigits,
          ...(isGoShorty ? { project: "goshorty", clientReference: newUser.clientReference } : {}),
        },
      });
    } catch (error) {
      if (error?.code === 11000) {
        const field = Object.keys(error.keyPattern || {})[0];
        return res.status(400).json({
          message:
            field === "drivingLicenceNumber"
              ? "A customer already exists with this driving licence number."
              : "A user already exists with this email.",
        });
      }
      next(error);
    }
  },
);

router.post("/login", async (req, res, next) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res
        .status(400)
        .json({ message: "Please provide both email and password" });
    }

    const user = await User.findOne({ email: email.toLowerCase() });
    if (!user) {
      return res.status(401).json({ message: "Invalid credentials" });
    }

    if (
      user.status === "Suspended" &&
      user.suspendedUntil &&
      new Date(user.suspendedUntil) <= new Date()
    ) {
      user.status = "Active";
      user.suspendedAt = null;
      user.suspendedUntil = null;
      user.suspendedBy = null;
      await user.save();
    }

    if (user.status === "Suspended") {
      const untilText = user.suspendedUntil
        ? ` until ${new Date(user.suspendedUntil).toLocaleString("en-GB")}`
        : "";
      return res.status(403).json({
        message: `Your account is suspended${untilText}. Contact an administrator.`,
      });
    }

    if (user.expiresAt && new Date() > user.expiresAt) {
      if (user.role === "Sub Admin") {
        return res.status(403).json({
          message:
            "Your access window has expired. Contact a Super Admin for more subscription.",
        });
      }

      if (user.role === "Customer") {
        const creator = await User.findById(user.createdBy).select(
          "fullName email",
        );
        const managerName = creator
          ? creator.fullName
          : "your system administrator";
        const managerEmail = creator ? creator.email : "support";
        return res.status(403).json({
          message: `Your access window has expired. Contact your administrator ${managerName} (${managerEmail}) for more subscription.`,
        });
      }
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.status(401).json({ message: "Invalid credentials" });
    }

    const accessToken = jwt.sign(
      { id: user._id, role: user.role, email: user.email },
      process.env.JWT_SECRET,
      { expiresIn: "15m" },
    );

    const refreshToken = jwt.sign(
      { id: user._id },
      process.env.JWT_REFRESH_SECRET,
      { expiresIn: "7d" },
    );

    user.refreshTokens.push(refreshToken);
    await user.save();

    const cookieOptions = getCookieOptions(req);

    res.cookie("accessToken", accessToken, {
      ...cookieOptions,
      maxAge: 15 * 60 * 1000, 
    });

    res.cookie("refreshToken", refreshToken, {
      ...cookieOptions,
      maxAge: 7 * 24 * 60 * 60 * 1000, 
    });

    if (user.role === "Customer") {
      return res.status(200).json({
        success: true,
        message: "Customer logged in successfully",
        user: {
          id: user._id,
          email: user.email,
          role: user.role,
        },
      });
    }

    let dashboardRoute = "/sub-admin/dashboard";
    if (user.role === "Super Admin") {
      dashboardRoute = "/super-admin/dashboard";
    }

    return res.status(200).json({
      success: true,
      redirectTo: dashboardRoute,
      user: {
        id: user._id,
        fullName: user.fullName,
        email: user.email,
        role: user.role,
        status: user.status,
      },
    });
  } catch (error) {
    next(error);
  }
});

router.post("/logout", verifyJWT, async (req, res, next) => {
  try {
    const refreshToken = req.cookies ? req.cookies.refreshToken : null;

    if (refreshToken) {
      await User.findByIdAndUpdate(req.user._id, {
        $pull: { refreshTokens: refreshToken },
      });
    }

    const cookieOptions = getCookieOptions(req);

    res.clearCookie("accessToken", cookieOptions);
    res.clearCookie("refreshToken", cookieOptions);

    return res.status(200).json({
      success: true,
      message: `${req.user.role} logged out successfully. Session tokens completely cleared.`,
    });
  } catch (error) {
    next(error);
  }
});

router.post("/refresh-token", async (req, res, next) => {
  try {
    const refreshToken = req.cookies ? req.cookies.refreshToken : null;

    if (!refreshToken) {
      const cookieOptions = getCookieOptions(req);
      res.clearCookie("accessToken", cookieOptions);
      res.clearCookie("refreshToken", cookieOptions);
      return res
        .status(401)
        .json({ message: "Unauthorized: Missing refresh token" });
    }

    let decoded;
    try {
      decoded = jwt.verify(refreshToken, process.env.JWT_REFRESH_SECRET);
    } catch (e) {
      const cookieOptions = getCookieOptions(req);
      res.clearCookie("accessToken", cookieOptions);
      res.clearCookie("refreshToken", cookieOptions);
      return res
        .status(401)
        .json({ message: "Unauthorized: Invalid or expired refresh token" });
    }

    const user = await User.findById(decoded.id);
    if (!user || !Array.isArray(user.refreshTokens)) {
      const cookieOptions = getCookieOptions(req);
      res.clearCookie("accessToken", cookieOptions);
      res.clearCookie("refreshToken", cookieOptions);
      return res.status(401).json({ message: "Unauthorized: Session invalid" });
    }

    if (!user.refreshTokens.includes(refreshToken)) {
      const cookieOptions = getCookieOptions(req);
      res.clearCookie("accessToken", cookieOptions);
      res.clearCookie("refreshToken", cookieOptions);
      return res
        .status(401)
        .json({ message: "Unauthorized: Refresh token not recognized" });
    }

    const accessToken = jwt.sign(
      { id: user._id, role: user.role, email: user.email },
      process.env.JWT_SECRET,
      { expiresIn: "15m" },
    );

    const cookieOptions = getCookieOptions(req);

    res.cookie("accessToken", accessToken, {
      ...cookieOptions,
      maxAge: 15 * 60 * 1000,
    });

    return res
      .status(200)
      .json({ success: true, message: "Access token refreshed" });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
