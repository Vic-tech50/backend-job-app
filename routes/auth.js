var express = require('express');
//npm install bcryptjs
const bcrypt = require("bcryptjs"); //To Hash The Password
const db = require("../db"); //import database connection from db.js
const jwt = require('jsonwebtoken')
require("dotenv").config(); //npm install dotenv
const authenticateJWT = require('../middleware/jwt')
// npm install nodemailer crypto
const crypto = require("crypto");
const nodemailer = require("nodemailer");
const sendEmail = require("../config/email");
const rateLimit = require("express-rate-limit");

const router = express.Router();

const loginLimiter = rateLimit({
  windowMs: 10 * 60 * 1000, // 10 minutes
  max: 5, // only 5 login attempts
  message: {
    status: 429,
    message: "Too many login attempts. Try again later."
  },
});


// Create a GET route to hash a password.
router.get("/md", async (req, res) => {
    try {
        // Hash the password using 10 salt rounds.
        const md = await bcrypt.hash("password", 10);

        // Send the hashed password as the response.
        res.send(md);
    } catch (error) {
        // Handle any error that occurs during hashing.
        res.status(500).json({
            message: "Failed to hash password"
        });
    }
});

/**
 * REGISTER
 */

//registration api
router.post("/register", async (req, res) => {
  try {
    
    const { name, email, password, role } = req.body;

      // Basic validation
    if (!name || !email || !password || !role) {
      return res.status(422).json({
        success: false,
        message: "All fields are required"
      });
    }

    
    // Password length check
    if (password.length < 8) {
      return res.status(422).json({
        success: false,
        message: "Password must be at least 8 characters"
      });
    }

    const [existing] = await db.query("SELECT * FROM users WHERE email = ?", [email]);
    if (existing.length > 0) return res.status(400).json({ message: "Email already exists" });

  

    const hashed = await bcrypt.hash(password, 10);
    const date = new Date();

    await db.query("INSERT INTO users (fullname, email, password, role,date) VALUES (?, ?, ?, ?, ?)", [
      name,
      email,
      hashed,
      role || "worker",
      date

    ]);
  

    res.status(201).json({ message: "User registered successfully" });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});


/**
 * LOGIN
 */

router.post("/login", loginLimiter, async (req, res) => {
  try {
    const { email, password } = req.body;

    // Basic validation
    if (!email || !password) {
      return res.status(422).json({
        success: false,
        message: "Email and password are required"
      });
    }

    // Find user
    const [rows] = await db.query(
      "SELECT * FROM users WHERE email = ?",
      [email]
    );

    if (rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "User not found"
      });
    }

    const user = rows[0];

    // Check password
    const validPassword = await bcrypt.compare(password, user.password);
    if (!validPassword) {
      return res.status(401).json({
        success: false,
        message: "Invalid credentials"
      });
    }

    // Generate JWT
    const token = jwt.sign(
      { id: user.id, email: user.email, role: user.role },
      process.env.JWT_SECRET,
      { expiresIn: "7d" }
    );

    // ONE response only
    return res.status(200).json({
      success: true,
      message:
        user.role === "messenger"
          ? "Messenger login successful"
          : "Worker login successful",
      token,
      user: {
        id: user.id,
        fullname: user.fullname,
        email: user.email,
        role: user.role,
        passport: user.passport,
        phone: user.phone,
        state: user.state,
        lga: user.lga,
        street: user.street,
        occupation: user.occupation,
        yearofexperience: user.yearofexperience,
        dob: user.dob,
        date: user.date,
        gender: user.gender,
        status: user.status
      }
    });

  } catch (err) {
    console.error(err);
    return res.status(500).json({
      success: false,
      message: "Server error"
    });
  }
});

router.get("/logout", (req, res) => {
  req.session.destroy((err) => {
    if (err) {
      console.error(err);
      return res.status(500).send("Could not log out.");
    }
    res.clearCookie("connect.sid");
    res.redirect("/auth/login");
  });
});


router.post('/biometric-unlock', authenticateJWT, (req, res) => {
  res.json({
    success: true,
    message: 'Unlocked successfully',
    user: req.user,
  });
});



router.post("/updateprofile", async (req, res) => {
  try {
    
    const { fullname, email, id, phoneNumber, dateOfBirth, gender, occupation, experience, state, lga, streetAddress } = req.body;

      // Basic validation
    if (!fullname || !email) {
      return res.status(422).json({
        success: false,
        message: "All fields are required"
      });
    }

    const status = 1;

    await db.query("UPDATE users SET fullname = ?, email = ?, phone = ?, dob = ?, gender = ?, occupation = ?, yearofexperience = ?, state = ?, lga = ?, street = ?, status = ? WHERE id = ?", [
      fullname,
      email,
      phoneNumber,
      dateOfBirth,
      gender,
      occupation,
      experience,
      state,
      lga,
      streetAddress,
      status,
      id

    ]);
  

    res.status(201).json({ message: "Worker Details Saved successfully" });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.get('/login', function(req, res) {
  res.render('admin/auth/login',  {
        success: req.query.success === 'password-updated',
        error: req.query.error || null
    });
});


router.get('/forgetpassword', function(req, res) {
  res.render('admin/auth/forgetpassword');
});


router.post("/forgetPassword", async (req, res) => {
    try {
        // Get and validate email
        const email = req.body.email?.trim().toLowerCase();

        if (!email) {
            req.flash("error", "Email is required.");
            return res.redirect("back");
        }

        // Find user by email
        const [rows] = await db.query(
            `SELECT id, email, fullname
             FROM users
             WHERE email = ?
             LIMIT 1`,
            [email]
        );

        // Use the same response whether the account exists or not
        const successMessage =
            "If an account exists with this email, you will receive a password reset link.";

        if (rows.length === 0) {
            req.flash("success", successMessage);
            return res.redirect("back");
        }

        const user = rows[0];

        // Generate a secure random token
        const resetToken = crypto.randomBytes(32).toString("hex");

        // Hash the token before storing it
        const hashedToken = crypto
            .createHash("sha256")
            .update(resetToken)
            .digest("hex");

        // Token expires after 60 minutes
        const expires = new Date(Date.now() + 60 * 60 * 1000);

        // Save hashed token and expiration time
        await db.query(
            `UPDATE users
             SET reset_token = ?, reset_expires = ?
             WHERE id = ?`,
            [hashedToken, expires, user.id]
        );

        // Generate reset URL using your application domain
        const resetLink = new URL(
            `/auth/reset-password/${resetToken}`,
            process.env.APP_URL
        ).toString();

        // Send password reset email
        try {
            await sendEmail({
                to: user.email,
                subject: "Password Reset Request",
                template: "forgetpassword.ejs",
                data: {
                    name: user.fullname,
                    resetLink,
                    expiry_minutes: 60,
                    company_name: process.env.APP_NAME || "Your Company",
                    support_email: process.env.SUPPORT_EMAIL || "",
                    year: new Date().getFullYear(),
                    logo_url: `${process.env.APP_URL}/images/logo.png`
                }
            });
        } catch (emailError) {
            // Invalidate token if email delivery fails
            await db.query(
                `UPDATE users
                 SET reset_token = NULL, reset_expires = NULL
                 WHERE id = ?`,
                [user.id]
            );

            throw emailError;
        }

        req.flash("success", successMessage);
        return res.redirect("back");

    } catch (error) {
        console.error("Forgot Password Error:", error);

        req.flash(
            "error",
            "Unable to process your request. Please try again later."
        );

        return res.redirect("back");
    }
});


router.get("/reset-password/:token", async (req, res) => {
    try {
        // Get token from URL
        const { token } = req.params;

        // Hash the received token
        const hashedToken = crypto
            .createHash("sha256")
            .update(token)
            .digest("hex");

        // Find user with a valid, unexpired token
        const [rows] = await db.query(
            `SELECT id, email
             FROM users
             WHERE reset_token = ?
             AND reset_expires > NOW()
             LIMIT 1`,
            [hashedToken]
        );

        if (rows.length === 0) {
            req.flash("error", "This password reset link is invalid or has expired.");
            return res.redirect("/admin/auth/forgetPassword");
        }

        // Display your reset password page
        return res.render("admin/auth/resetpassword", {
            token
        });

    } catch (error) {
        console.error("Reset Token Error:", error);
        req.flash("error", "Something went wrong.");
        return res.redirect("/admin/auth/forgetPassword");
    }
});

router.post("/reset-password", async (req, res) => {
    try {
        const { token, password, confirmPassword } = req.body;

        if (!token || !password || !confirmPassword) {
            req.flash("error", "All fields are required.");
            return res.redirect("back");
        }

        if (password.length < 8) {
            req.flash("error", "Password must be at least 8 characters.");
            return res.redirect("back");
        }

        if (password !== confirmPassword) {
            req.flash("error", "Passwords do not match.");
            return res.redirect("back");
        }

        // Hash the reset token
        const hashedToken = crypto
            .createHash("sha256")
            .update(token)
            .digest("hex");

        // Verify token is still valid
        const [rows] = await db.query(
            `SELECT id FROM users
             WHERE reset_token = ?
             AND reset_expires > NOW()
             LIMIT 1`,
            [hashedToken]
        );

        if (rows.length === 0) {
            req.flash("error", "Invalid or expired reset link.");
            return res.redirect("/auth/forgetPassword");
        }

        // Hash new password
        const hashedPassword = await bcrypt.hash(password, 12);

        // Update password and invalidate token
        await db.query(
            `UPDATE users
             SET password = ?,
                 reset_token = NULL,
                 reset_expires = NULL
             WHERE id = ?`,
            [hashedPassword, rows[0].id]
        );

        req.flash("success", "Password updated successfully. Please log in.");
        return res.redirect("/auth/login");

    } catch (error) {
        console.error("Password Reset Error:", error);

        req.flash("error", "Unable to reset password. Please try again.");
        return res.redirect("back");
    }
});




router.post("/admin/login", loginLimiter, async (req, res) => {
    try {
        // Get login details
        let { email, password } = req.body;

        // Basic validation
        if (!email || !password) {
            req.flash("error", "Email and password are required");
            return res.redirect("/auth/login");
        }

        // Normalize email
        email = email.trim().toLowerCase();

        // Check if session middleware is configured
        if (!req.session) {
            throw new Error("Session middleware is not configured");
        }

        // Find user in database
        const [rows] = await db.query(
            "SELECT * FROM users WHERE email = ? LIMIT 1",
            [email]
        );

        // Check if user exists
        if (rows.length === 0) {
            req.flash("error", "Invalid email or password");
            return res.redirect("/auth/login");
        }

        const user = rows[0];

        // Verify password
        const validPassword = await bcrypt.compare(
            password,
            user.password
        );

        if (!validPassword) {
            req.flash("error", "Invalid email or password");
            return res.redirect("/auth/login");
        }

        // Check user role BEFORE creating an authenticated session
        if (user.role !== "admin") {
            req.flash("error", "You are not authorized to access this area");
            return res.redirect("/auth/login");
        }

        // Regenerate session to prevent session fixation
        await new Promise((resolve, reject) => {
            req.session.regenerate((err) => {
                if (err) return reject(err);
                resolve();
            });
        });

        // Store authenticated user information
        req.session.user = {
            id: user.id,
            name: user.fullname,
            image: user.image,
            date: user.date,
            email: user.email,
            address: user.address,
            country: user.country,
            phone: user.phone,
            role: user.role
        };

        // Explicitly save session before redirecting
        await new Promise((resolve, reject) => {
            req.session.save((err) => {
                if (err) return reject(err);
                resolve();
            });
        });

        // Redirect to admin dashboard
        return res.redirect("/admin/dashboard");

    } catch (err) {

        console.error("Admin Login Error:", err);

        req.flash("error", "Something went wrong. Please try again.");

        return res.redirect("/auth/login");
    }
});

router.get("/admin/logout", (req, res) => {
  req.session.destroy((err) => {
    if (err) {
      console.error(err);
      return res.status(500).send("Could not log out.");
    }
    res.clearCookie("connect.sid");
    res.redirect("/auth/login");
  });
});


// router.post("/admin/login", loginLimiter, async (req, res) => {
//   try {
//     const { email, password } = req.body;

//     // Basic validation
//     if (!email || !password) {
//       req.flash("error", "Email and password are required");
//     }

//     // Find user
//     const [rows] = await db.query(
//       "SELECT * FROM users WHERE email = ?",
//       [email]
//     );

//     if (rows.length === 0) {
//      req.flash("error", "User Not Found");
//      return res.redirect('back');
//     }

//     const user = rows[0];

//     // Check password
//     const validPassword = await bcrypt.compare(password, user.password);
//     if (!validPassword) {
//       req.flash("error", "Invalid Credentials");
//       return res.redirect('back');
//     }

//     // Generate JWT
//     const token = jwt.sign(
//       { id: user.id, email: user.email, role: user.role },
//       process.env.JWT_SECRET,
//       { expiresIn: "7d" }
//     );

//        // Set session data
//     req.session.user = {
//       id: user.id,
//       name: user.name,
//       image: user.image,
//       date: user.date,
//       email: user.email,
//       address: user.address,
//       country: user.country,
//       phone: user.phone,
//       role: user.role,
//     };

//      // Redirect based on role
//     if (user.role === "admin") { 
//       return res.redirect("/admin/dashboard");
//     } else {
//       req.flash('error', 'You are not allowed')
//       return res.redirect('back');
//     }

//   } catch (err) {
//     console.error(err);
//    req.flash("error", "Something Went Wrong");
//    return res.redirect('back');
//   }
// });

module.exports = router;
