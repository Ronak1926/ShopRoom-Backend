export const openApiSpec = {
  openapi: "3.0.3",
  info: {
    title: "CounterCircle API",
    version: "1.0.0",
    description: "Full-stack platform for shopkeepers and customers — API reference.",
  },
  servers: [
    { url: "http://localhost:3001", description: "Local dev" },
  ],
  tags: [
    { name: "Customers", description: "Customer registration, login, profile" },
    { name: "Customer MFA", description: "Multi-factor auth for customers" },
    { name: "Customer Preferences", description: "Notification & device preferences" },
    { name: "Customer Devices", description: "Push notification device management" },
    { name: "OTP", description: "Email OTP send & verify" },
    { name: "Shopkeeper", description: "Shopkeeper registration flow, login, billing" },
    { name: "Shopkeeper MFA", description: "Multi-factor auth for shopkeepers" },
    { name: "Shop", description: "Shop management, invite links, join/leave" },
    { name: "Rooms", description: "Room discovery, details, members" },
    { name: "Messages", description: "Room chat messages" },
    { name: "Notifications – Designs", description: "Notification design CRUD" },
    { name: "Notifications – Assets", description: "Image asset uploads" },
    { name: "Notifications – Templates", description: "Template catalog" },
    { name: "Notifications – Catalog", description: "Animations, categories, capabilities" },
    { name: "Notifications – Send", description: "Dispatch & analytics" },
    { name: "Notifications – Schedules", description: "Scheduled sends" },
    { name: "Notifications – Delivery", description: "Customer-facing notification feed" },
    { name: "Notifications – Preferences", description: "Shopkeeper notification preferences" },
    { name: "Billing", description: "Plan billing & renewal" },
    { name: "Coupons", description: "Welcome offer & coupon management" },
    { name: "Security", description: "Security events, password reset, account deletion" },
    { name: "Public", description: "Contact form, newsletter, public stats" },
    { name: "Ops", description: "Health, readiness, metrics" },
    { name: "Client Errors", description: "Frontend error reporting" },
  ],
  components: {
    securitySchemes: {
      customerAuth: {
        type: "http",
        scheme: "bearer",
        bearerFormat: "JWT",
        description: "Customer JWT token",
      },
      shopkeeperAuth: {
        type: "http",
        scheme: "bearer",
        bearerFormat: "JWT",
        description: "Shopkeeper JWT token",
      },
    },
    schemas: {
      Error: {
        type: "object",
        properties: {
          message: { type: "string" },
        },
        required: ["message"],
      },
      Pagination: {
        type: "object",
        properties: {
          page: { type: "integer" },
          limit: { type: "integer" },
          total: { type: "integer" },
          totalPages: { type: "integer" },
        },
      },
    },
  },
  paths: {
    // ════════════════════════════════════════════════════════════════════════
    //  CUSTOMERS
    // ════════════════════════════════════════════════════════════════════════
    "/api/customers/register": {
      post: {
        tags: ["Customers"],
        summary: "Register a new customer",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["fullName", "email", "password"],
                properties: {
                  fullName: { type: "string" },
                  email: { type: "string", format: "email" },
                  password: { type: "string", minLength: 8 },
                  allowLocationAccess: { type: "boolean" },
                  latitude: { type: "number" },
                  longitude: { type: "number" },
                },
              },
            },
          },
        },
        responses: {
          "200": {
            description: "Customer created, verification email sent",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    customerId: { type: "string" },
                    customer: { type: "object" },
                    verificationToken: { type: "string" },
                    message: { type: "string" },
                  },
                },
              },
            },
          },
          "400": { description: "Validation error" },
          "409": { description: "Email already registered" },
        },
      },
    },
    "/api/customers/login": {
      post: {
        tags: ["Customers"],
        summary: "Login customer",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["email", "password"],
                properties: {
                  email: { type: "string", format: "email" },
                  password: { type: "string" },
                },
              },
            },
          },
        },
        responses: {
          "200": {
            description: "JWT token or MFA challenge",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    token: { type: "string" },
                    customerId: { type: "string" },
                    mfaRequired: { type: "boolean" },
                    mfaToken: { type: "string" },
                  },
                },
              },
            },
          },
          "401": { description: "Invalid credentials" },
          "403": { description: "Email not verified (code: EMAIL_NOT_VERIFIED)" },
        },
      },
    },
    "/api/customers/verify-email": {
      post: {
        tags: ["Customers"],
        summary: "Confirm email with OTP",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["email", "code", "verificationToken"],
                properties: {
                  email: { type: "string", format: "email" },
                  code: { type: "string", description: "6-digit OTP" },
                  verificationToken: { type: "string" },
                },
              },
            },
          },
        },
        responses: {
          "200": { description: "Email confirmed, session returned or MFA challenge" },
          "400": { description: "Invalid or expired OTP" },
        },
      },
    },
    "/api/customers/google-auth": {
      post: {
        tags: ["Customers"],
        summary: "Google OAuth login/register",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["idToken"],
                properties: {
                  idToken: { type: "string" },
                },
              },
            },
          },
        },
        responses: {
          "200": { description: "JWT token returned" },
          "401": { description: "Invalid Google token" },
        },
      },
    },
    "/api/customers/logout": {
      post: {
        tags: ["Customers"],
        summary: "Logout (clear session cookie)",
        responses: {
          "200": { description: "Logged out" },
        },
      },
    },
    "/api/customers/me": {
      get: {
        tags: ["Customers"],
        summary: "Get current customer profile",
        security: [{ customerAuth: [] }],
        responses: {
          "200": { description: "Customer profile" },
          "401": { description: "Unauthorized" },
        },
      },
      patch: {
        tags: ["Customers"],
        summary: "Update customer profile",
        security: [{ customerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  fullName: { type: "string" },
                  avatarBase64: { type: "string" },
                },
              },
            },
          },
        },
        responses: {
          "200": { description: "Updated profile" },
        },
      },
      delete: {
        tags: ["Security"],
        summary: "Delete customer account",
        security: [{ customerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["password"],
                properties: {
                  password: { type: "string" },
                },
              },
            },
          },
        },
        responses: {
          "200": { description: "Account deleted" },
        },
      },
    },
    "/api/customers/me/logout-all": {
      post: {
        tags: ["Customers"],
        summary: "Logout from all sessions",
        security: [{ customerAuth: [] }],
        responses: {
          "200": { description: "All sessions invalidated" },
        },
      },
    },
    "/api/customers/me/export": {
      post: {
        tags: ["Security"],
        summary: "Export customer data (GDPR)",
        security: [{ customerAuth: [] }],
        responses: {
          "200": { description: "JSON data export download" },
        },
      },
    },
    "/api/customers/me/security-events": {
      get: {
        tags: ["Security"],
        summary: "List customer security events",
        security: [{ customerAuth: [] }],
        responses: {
          "200": { description: "Security event log" },
        },
      },
    },
    "/api/customers/me/rooms": {
      get: {
        tags: ["Customers"],
        summary: "List rooms the customer has joined",
        security: [{ customerAuth: [] }],
        responses: {
          "200": { description: "Array of joined rooms" },
        },
      },
    },
    "/api/customers/me/rooms/{roomId}": {
      patch: {
        tags: ["Customer Preferences"],
        summary: "Mute/unmute a room",
        security: [{ customerAuth: [] }],
        parameters: [
          { name: "roomId", in: "path", required: true, schema: { type: "string" } },
        ],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  muted: { type: "boolean" },
                },
              },
            },
          },
        },
        responses: {
          "200": { description: "Mute preference updated" },
        },
      },
    },
    "/api/customers/me/coupons": {
      get: {
        tags: ["Coupons"],
        summary: "List coupons the customer has received",
        security: [{ customerAuth: [] }],
        responses: {
          "200": { description: "Array of coupons" },
        },
      },
    },
    "/api/customers/me/preferences": {
      get: {
        tags: ["Customer Preferences"],
        summary: "Get notification preferences",
        security: [{ customerAuth: [] }],
        responses: {
          "200": { description: "Preference object" },
        },
      },
      patch: {
        tags: ["Customer Preferences"],
        summary: "Update notification preferences",
        security: [{ customerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  pushEnabled: { type: "boolean" },
                  emailEnabled: { type: "boolean" },
                },
              },
            },
          },
        },
        responses: {
          "200": { description: "Preferences updated" },
        },
      },
    },
    "/api/customers/me/devices": {
      get: {
        tags: ["Customer Devices"],
        summary: "List registered push devices",
        security: [{ customerAuth: [] }],
        responses: {
          "200": { description: "Array of devices" },
        },
      },
      post: {
        tags: ["Customer Devices"],
        summary: "Register a push device (FCM token)",
        security: [{ customerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["token"],
                properties: {
                  token: { type: "string" },
                  platform: { type: "string", enum: ["web", "android", "ios"] },
                },
              },
            },
          },
        },
        responses: {
          "200": { description: "Device registered" },
        },
      },
      delete: {
        tags: ["Customer Devices"],
        summary: "Unregister current device",
        security: [{ customerAuth: [] }],
        responses: {
          "200": { description: "Device unregistered" },
        },
      },
    },
    "/api/customers/me/devices/{deviceId}": {
      delete: {
        tags: ["Customer Devices"],
        summary: "Remove a specific device",
        security: [{ customerAuth: [] }],
        parameters: [
          { name: "deviceId", in: "path", required: true, schema: { type: "string" } },
        ],
        responses: {
          "200": { description: "Device removed" },
        },
      },
    },
    "/api/customers/me/location": {
      put: {
        tags: ["Customers"],
        summary: "Report customer location",
        security: [{ customerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["latitude", "longitude"],
                properties: {
                  latitude: { type: "number" },
                  longitude: { type: "number" },
                },
              },
            },
          },
        },
        responses: {
          "200": { description: "Location updated" },
        },
      },
    },
    "/api/customers/forgot-password": {
      post: {
        tags: ["Security"],
        summary: "Send password reset email (customer)",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["email"],
                properties: {
                  email: { type: "string", format: "email" },
                },
              },
            },
          },
        },
        responses: {
          "200": { description: "Reset email sent (always 200 to prevent enumeration)" },
        },
      },
    },
    "/api/customers/reset-password": {
      post: {
        tags: ["Security"],
        summary: "Reset password with token (customer)",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["token", "password"],
                properties: {
                  token: { type: "string" },
                  password: { type: "string", minLength: 8 },
                },
              },
            },
          },
        },
        responses: {
          "200": { description: "Password reset" },
          "400": { description: "Invalid or expired token" },
        },
      },
    },
    "/api/customers/me/password": {
      patch: {
        tags: ["Security"],
        summary: "Change password (customer)",
        security: [{ customerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["currentPassword", "newPassword"],
                properties: {
                  currentPassword: { type: "string" },
                  newPassword: { type: "string", minLength: 8 },
                },
              },
            },
          },
        },
        responses: {
          "200": { description: "Password changed" },
        },
      },
    },
    // Customer MFA
    "/api/customers/me/mfa": {
      get: {
        tags: ["Customer MFA"],
        summary: "Get MFA status",
        security: [{ customerAuth: [] }],
        responses: {
          "200": { description: "MFA enabled/disabled status" },
        },
      },
    },
    "/api/customers/me/mfa/setup": {
      post: {
        tags: ["Customer MFA"],
        summary: "Start MFA setup (get QR code)",
        security: [{ customerAuth: [] }],
        responses: {
          "200": { description: "TOTP secret and QR code URI" },
        },
      },
    },
    "/api/customers/me/mfa/enable": {
      post: {
        tags: ["Customer MFA"],
        summary: "Enable MFA with TOTP code",
        security: [{ customerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["code"],
                properties: {
                  code: { type: "string" },
                },
              },
            },
          },
        },
        responses: {
          "200": { description: "MFA enabled, recovery codes returned" },
        },
      },
    },
    "/api/customers/me/mfa/disable": {
      post: {
        tags: ["Customer MFA"],
        summary: "Disable MFA",
        security: [{ customerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["code"],
                properties: {
                  code: { type: "string" },
                },
              },
            },
          },
        },
        responses: {
          "200": { description: "MFA disabled" },
        },
      },
    },
    "/api/customers/me/mfa/recovery-codes": {
      post: {
        tags: ["Customer MFA"],
        summary: "Regenerate recovery codes",
        security: [{ customerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["code"],
                properties: {
                  code: { type: "string" },
                },
              },
            },
          },
        },
        responses: {
          "200": { description: "New recovery codes" },
        },
      },
    },
    "/api/customers/login/mfa": {
      post: {
        tags: ["Customer MFA"],
        summary: "Complete login with MFA code",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["mfaToken", "code"],
                properties: {
                  mfaToken: { type: "string" },
                  code: { type: "string" },
                },
              },
            },
          },
        },
        responses: {
          "200": { description: "JWT token returned" },
          "401": { description: "Invalid MFA code" },
        },
      },
    },

    // ════════════════════════════════════════════════════════════════════════
    //  OTP
    // ════════════════════════════════════════════════════════════════════════
    "/api/otp/send": {
      post: {
        tags: ["OTP"],
        summary: "Send email OTP",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["email"],
                properties: {
                  email: { type: "string", format: "email" },
                },
              },
            },
          },
        },
        responses: {
          "200": { description: "OTP sent" },
          "429": { description: "Rate limited" },
        },
      },
    },
    "/api/otp/verify": {
      post: {
        tags: ["OTP"],
        summary: "Verify email OTP",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["email", "otp"],
                properties: {
                  email: { type: "string", format: "email" },
                  otp: { type: "string" },
                },
              },
            },
          },
        },
        responses: {
          "200": { description: "OTP valid" },
          "400": { description: "Invalid OTP" },
        },
      },
    },

    // ════════════════════════════════════════════════════════════════════════
    //  SHOPKEEPER
    // ════════════════════════════════════════════════════════════════════════
    "/api/shopkeeper/draft/init": {
      post: {
        tags: ["Shopkeeper"],
        summary: "Initialize a registration draft",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["email", "password"],
                properties: {
                  email: { type: "string", format: "email" },
                  password: { type: "string" },
                },
              },
            },
          },
        },
        responses: {
          "200": {
            description: "Draft created",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    draftId: { type: "string" },
                  },
                },
              },
            },
          },
          "400": { description: "Validation error" },
        },
      },
    },
    "/api/shopkeeper/draft/{draftId}": {
      put: {
        tags: ["Shopkeeper"],
        summary: "Update registration draft",
        parameters: [
          { name: "draftId", in: "path", required: true, schema: { type: "string" } },
        ],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["step", "data"],
                properties: {
                  step: { type: "integer", minimum: 1, maximum: 4 },
                  data: {
                    type: "object",
                    properties: {
                      shopName: { type: "string" },
                      shopCategory: { type: "string" },
                      address: { type: "string" },
                      city: { type: "string" },
                      state: { type: "string" },
                      pincode: { type: "string" },
                      description: { type: "string" },
                      latitude: { type: "number" },
                      longitude: { type: "number" },
                    },
                  },
                },
              },
            },
          },
        },
        responses: {
          "200": { description: "Draft updated" },
        },
      },
    },
    "/api/shopkeeper/validate-phone": {
      post: {
        tags: ["Shopkeeper"],
        summary: "Validate phone number format",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["phoneNumber"],
                properties: {
                  phoneNumber: { type: "string" },
                },
              },
            },
          },
        },
        responses: {
          "200": { description: "Phone number is valid" },
          "400": { description: "Invalid phone" },
        },
      },
    },
    "/api/shopkeeper/phone/send-otp": {
      post: {
        tags: ["Shopkeeper"],
        summary: "Send phone OTP via Twilio",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["phoneNumber", "draftId"],
                properties: {
                  phoneNumber: { type: "string" },
                  draftId: { type: "string" },
                },
              },
            },
          },
        },
        responses: {
          "200": { description: "OTP sent" },
          "429": { description: "Rate limited" },
        },
      },
    },
    "/api/shopkeeper/phone/verify-otp": {
      post: {
        tags: ["Shopkeeper"],
        summary: "Verify phone OTP",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["draftId", "code"],
                properties: {
                  draftId: { type: "string" },
                  code: { type: "string" },
                },
              },
            },
          },
        },
        responses: {
          "200": { description: "Phone verified, phone_verified token returned" },
        },
      },
    },
    "/api/shopkeeper/upload-logo": {
      post: {
        tags: ["Shopkeeper"],
        summary: "Upload shop logo (base64)",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["image"],
                properties: {
                  image: { type: "string", description: "Base64-encoded image" },
                  draftId: { type: "string" },
                },
              },
            },
          },
        },
        responses: {
          "200": { description: "Cloudinary URL returned" },
        },
      },
    },
    "/api/shopkeeper/payment/create-order": {
      post: {
        tags: ["Shopkeeper"],
        summary: "Create Razorpay payment order",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["draftId", "planType"],
                properties: {
                  draftId: { type: "string" },
                  planType: { type: "string", enum: ["1m", "2m", "3m"] },
                },
              },
            },
          },
        },
        responses: {
          "200": { description: "Razorpay order details" },
        },
      },
    },
    "/api/shopkeeper/payment/verify": {
      post: {
        tags: ["Shopkeeper"],
        summary: "Verify Razorpay payment & complete registration",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["draftId", "razorpayOrderId", "razorpayPaymentId", "razorpaySignature"],
                properties: {
                  draftId: { type: "string" },
                  razorpayOrderId: { type: "string" },
                  razorpayPaymentId: { type: "string" },
                  razorpaySignature: { type: "string" },
                },
              },
            },
          },
        },
        responses: {
          "200": { description: "Registration complete, JWT returned" },
        },
      },
    },
    "/api/shopkeeper/payment/webhook": {
      post: {
        tags: ["Shopkeeper"],
        summary: "Razorpay webhook handler",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { type: "object" },
            },
          },
        },
        responses: {
          "200": { description: "Webhook processed" },
        },
      },
    },
    "/api/shopkeeper/login": {
      post: {
        tags: ["Shopkeeper"],
        summary: "Login shopkeeper",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["email", "password"],
                properties: {
                  email: { type: "string", format: "email" },
                  password: { type: "string" },
                },
              },
            },
          },
        },
        responses: {
          "200": { description: "JWT token returned" },
          "401": { description: "Invalid credentials" },
        },
      },
    },
    "/api/shopkeeper/logout": {
      post: {
        tags: ["Shopkeeper"],
        summary: "Logout shopkeeper (clear session cookie)",
        responses: {
          "200": { description: "Logged out" },
        },
      },
    },
    "/api/shopkeeper/logout-all": {
      post: {
        tags: ["Shopkeeper"],
        summary: "Logout from all shopkeeper sessions",
        security: [{ shopkeeperAuth: [] }],
        responses: {
          "200": { description: "All sessions invalidated" },
        },
      },
    },
    "/api/shopkeeper/me": {
      delete: {
        tags: ["Security"],
        summary: "Delete shopkeeper account",
        security: [{ shopkeeperAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["password"],
                properties: {
                  password: { type: "string" },
                },
              },
            },
          },
        },
        responses: {
          "200": { description: "Account deleted" },
        },
      },
    },
    "/api/shopkeeper/me/export": {
      post: {
        tags: ["Security"],
        summary: "Export shopkeeper data (GDPR)",
        security: [{ shopkeeperAuth: [] }],
        responses: {
          "200": { description: "JSON data export download" },
        },
      },
    },
    "/api/shopkeeper/me/security-events": {
      get: {
        tags: ["Security"],
        summary: "List shopkeeper security events",
        security: [{ shopkeeperAuth: [] }],
        responses: {
          "200": { description: "Security event log" },
        },
      },
    },
    "/api/shopkeeper/forgot-password": {
      post: {
        tags: ["Security"],
        summary: "Send password reset email (shopkeeper)",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["email"],
                properties: {
                  email: { type: "string", format: "email" },
                },
              },
            },
          },
        },
        responses: {
          "200": { description: "Reset email sent" },
        },
      },
    },
    "/api/shopkeeper/reset-password": {
      post: {
        tags: ["Security"],
        summary: "Reset password with token (shopkeeper)",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["token", "password"],
                properties: {
                  token: { type: "string" },
                  password: { type: "string", minLength: 8 },
                },
              },
            },
          },
        },
        responses: {
          "200": { description: "Password reset" },
        },
      },
    },
    "/api/shopkeeper/me/password": {
      patch: {
        tags: ["Security"],
        summary: "Change password (shopkeeper)",
        security: [{ shopkeeperAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["currentPassword", "newPassword"],
                properties: {
                  currentPassword: { type: "string" },
                  newPassword: { type: "string", minLength: 8 },
                },
              },
            },
          },
        },
        responses: {
          "200": { description: "Password changed" },
        },
      },
    },
    // Shopkeeper MFA
    "/api/shopkeeper/me/mfa": {
      get: {
        tags: ["Shopkeeper MFA"],
        summary: "Get MFA status",
        security: [{ shopkeeperAuth: [] }],
        responses: {
          "200": { description: "MFA status" },
        },
      },
    },
    "/api/shopkeeper/me/mfa/setup": {
      post: {
        tags: ["Shopkeeper MFA"],
        summary: "Start MFA setup",
        security: [{ shopkeeperAuth: [] }],
        responses: {
          "200": { description: "TOTP secret and QR URI" },
        },
      },
    },
    "/api/shopkeeper/me/mfa/enable": {
      post: {
        tags: ["Shopkeeper MFA"],
        summary: "Enable MFA",
        security: [{ shopkeeperAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["code"],
                properties: { code: { type: "string" } },
              },
            },
          },
        },
        responses: {
          "200": { description: "MFA enabled" },
        },
      },
    },
    "/api/shopkeeper/me/mfa/disable": {
      post: {
        tags: ["Shopkeeper MFA"],
        summary: "Disable MFA",
        security: [{ shopkeeperAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["code"],
                properties: { code: { type: "string" } },
              },
            },
          },
        },
        responses: {
          "200": { description: "MFA disabled" },
        },
      },
    },
    "/api/shopkeeper/me/mfa/recovery-codes": {
      post: {
        tags: ["Shopkeeper MFA"],
        summary: "Regenerate recovery codes",
        security: [{ shopkeeperAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["code"],
                properties: { code: { type: "string" } },
              },
            },
          },
        },
        responses: {
          "200": { description: "New recovery codes" },
        },
      },
    },
    "/api/shopkeeper/login/mfa": {
      post: {
        tags: ["Shopkeeper MFA"],
        summary: "Complete login with MFA code",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["mfaToken", "code"],
                properties: {
                  mfaToken: { type: "string" },
                  code: { type: "string" },
                },
              },
            },
          },
        },
        responses: {
          "200": { description: "JWT returned" },
        },
      },
    },

    // ════════════════════════════════════════════════════════════════════════
    //  BILLING
    // ════════════════════════════════════════════════════════════════════════
    "/api/shopkeeper/billing": {
      get: {
        tags: ["Billing"],
        summary: "Get billing & plan info",
        security: [{ shopkeeperAuth: [] }],
        responses: {
          "200": { description: "Billing details" },
        },
      },
    },
    "/api/shopkeeper/billing/invoices/{paymentId}": {
      get: {
        tags: ["Billing"],
        summary: "Get invoice for a payment",
        security: [{ shopkeeperAuth: [] }],
        parameters: [
          { name: "paymentId", in: "path", required: true, schema: { type: "string" } },
        ],
        responses: {
          "200": { description: "Invoice data" },
        },
      },
    },
    "/api/shopkeeper/billing/gstin": {
      put: {
        tags: ["Billing"],
        summary: "Set GSTIN for invoices",
        security: [{ shopkeeperAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["gstin"],
                properties: {
                  gstin: { type: "string" },
                },
              },
            },
          },
        },
        responses: {
          "200": { description: "GSTIN saved" },
        },
      },
    },
    "/api/shopkeeper/billing/order": {
      post: {
        tags: ["Billing"],
        summary: "Create a renewal order",
        security: [{ shopkeeperAuth: [] }],
        responses: {
          "200": { description: "Razorpay order for renewal" },
        },
      },
    },
    "/api/shopkeeper/billing/verify": {
      post: {
        tags: ["Billing"],
        summary: "Verify renewal payment",
        security: [{ shopkeeperAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["razorpayOrderId", "razorpayPaymentId", "razorpaySignature"],
                properties: {
                  razorpayOrderId: { type: "string" },
                  razorpayPaymentId: { type: "string" },
                  razorpaySignature: { type: "string" },
                },
              },
            },
          },
        },
        responses: {
          "200": { description: "Renewal verified" },
        },
      },
    },

    // ════════════════════════════════════════════════════════════════════════
    //  COUPONS / WELCOME OFFER
    // ════════════════════════════════════════════════════════════════════════
    "/api/shopkeeper/welcome-offer": {
      get: {
        tags: ["Coupons"],
        summary: "Get welcome offer config",
        security: [{ shopkeeperAuth: [] }],
        responses: {
          "200": { description: "Welcome offer settings" },
        },
      },
      put: {
        tags: ["Coupons"],
        summary: "Save welcome offer config",
        security: [{ shopkeeperAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  enabled: { type: "boolean" },
                  title: { type: "string" },
                  description: { type: "string" },
                  discountPercent: { type: "number" },
                  validDays: { type: "integer" },
                },
              },
            },
          },
        },
        responses: {
          "200": { description: "Offer saved" },
        },
      },
    },
    "/api/shopkeeper/coupons/{code}": {
      get: {
        tags: ["Coupons"],
        summary: "Look up a coupon by code",
        security: [{ shopkeeperAuth: [] }],
        parameters: [
          { name: "code", in: "path", required: true, schema: { type: "string" } },
        ],
        responses: {
          "200": { description: "Coupon details" },
          "404": { description: "Coupon not found" },
        },
      },
    },
    "/api/shopkeeper/coupons/{code}/redeem": {
      post: {
        tags: ["Coupons"],
        summary: "Redeem a coupon",
        security: [{ shopkeeperAuth: [] }],
        parameters: [
          { name: "code", in: "path", required: true, schema: { type: "string" } },
        ],
        responses: {
          "200": { description: "Coupon redeemed" },
        },
      },
    },

    // ════════════════════════════════════════════════════════════════════════
    //  SHOP
    // ════════════════════════════════════════════════════════════════════════
    "/api/shop/me": {
      get: {
        tags: ["Shop"],
        summary: "Get shopkeeper's own shop",
        security: [{ shopkeeperAuth: [] }],
        responses: {
          "200": { description: "Shop details with room info" },
        },
      },
    },
    "/api/shop/dashboard": {
      get: {
        tags: ["Shop"],
        summary: "Get dashboard data",
        security: [{ shopkeeperAuth: [] }],
        responses: {
          "200": { description: "Dashboard: shop info, room stats, recent joins" },
        },
      },
    },
    "/api/shop/profile": {
      get: {
        tags: ["Shop"],
        summary: "Get full shop profile",
        security: [{ shopkeeperAuth: [] }],
        responses: {
          "200": { description: "Full profile data" },
        },
      },
      patch: {
        tags: ["Shop"],
        summary: "Update shop profile",
        security: [{ shopkeeperAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  shopName: { type: "string" },
                  shopType: { type: "string" },
                  shopAddress: { type: "string" },
                  ownerName: { type: "string" },
                  lat: { type: "number" },
                  lng: { type: "number" },
                },
              },
            },
          },
        },
        responses: {
          "200": { description: "Profile updated" },
        },
      },
    },
    "/api/shop/members": {
      get: {
        tags: ["Shop"],
        summary: "Get paginated room members",
        security: [{ shopkeeperAuth: [] }],
        parameters: [
          { name: "page", in: "query", schema: { type: "integer", default: 0 } },
          { name: "limit", in: "query", schema: { type: "integer", default: 10 } },
        ],
        responses: {
          "200": { description: "Member list with pagination" },
        },
      },
    },
    "/api/shop/room/images": {
      patch: {
        tags: ["Shop"],
        summary: "Update shop logo and/or room cover image",
        security: [{ shopkeeperAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  logoBase64: { type: "string" },
                  coverBase64: { type: "string" },
                },
              },
            },
          },
        },
        responses: {
          "200": { description: "Images updated" },
        },
      },
    },
    "/api/shop/invite/{code}": {
      get: {
        tags: ["Shop"],
        summary: "Preview invite link (public)",
        parameters: [
          { name: "code", in: "path", required: true, schema: { type: "string" } },
        ],
        responses: {
          "200": { description: "Shop preview for the invite" },
          "404": { description: "Invalid invite code" },
        },
      },
    },
    "/api/shop/join/{code}": {
      post: {
        tags: ["Shop"],
        summary: "Join a shop room via invite code",
        security: [{ customerAuth: [] }],
        parameters: [
          { name: "code", in: "path", required: true, schema: { type: "string" } },
        ],
        responses: {
          "200": { description: "Joined (idempotent)" },
        },
      },
    },
    "/api/shop/room/{roomId}/leave": {
      delete: {
        tags: ["Shop"],
        summary: "Leave a shop room",
        security: [{ customerAuth: [] }],
        parameters: [
          { name: "roomId", in: "path", required: true, schema: { type: "string" } },
        ],
        responses: {
          "200": { description: "Left the room" },
        },
      },
    },

    // ════════════════════════════════════════════════════════════════════════
    //  ROOMS
    // ════════════════════════════════════════════════════════════════════════
    "/api/rooms/discover": {
      get: {
        tags: ["Rooms"],
        summary: "Discover nearby rooms",
        security: [{ customerAuth: [] }],
        parameters: [
          { name: "lat", in: "query", schema: { type: "number" } },
          { name: "lng", in: "query", schema: { type: "number" } },
          { name: "page", in: "query", schema: { type: "integer" } },
          { name: "limit", in: "query", schema: { type: "integer" } },
        ],
        responses: {
          "200": { description: "Paginated room list with distance & trending" },
        },
      },
    },
    "/api/rooms/map-pins": {
      get: {
        tags: ["Rooms"],
        summary: "Get map pins for nearby rooms",
        security: [{ customerAuth: [] }],
        parameters: [
          { name: "neLat", in: "query", schema: { type: "number" } },
          { name: "neLng", in: "query", schema: { type: "number" } },
          { name: "swLat", in: "query", schema: { type: "number" } },
          { name: "swLng", in: "query", schema: { type: "number" } },
        ],
        responses: {
          "200": { description: "Array of map pin objects" },
        },
      },
    },
    "/api/rooms/{roomId}": {
      get: {
        tags: ["Rooms"],
        summary: "Get room details",
        security: [{ customerAuth: [] }, { shopkeeperAuth: [] }],
        parameters: [
          { name: "roomId", in: "path", required: true, schema: { type: "string" } },
        ],
        responses: {
          "200": { description: "Room details" },
        },
      },
    },
    "/api/rooms/{roomId}/members": {
      get: {
        tags: ["Rooms"],
        summary: "Get room member list",
        security: [{ customerAuth: [] }, { shopkeeperAuth: [] }],
        parameters: [
          { name: "roomId", in: "path", required: true, schema: { type: "string" } },
          { name: "page", in: "query", schema: { type: "integer" } },
          { name: "limit", in: "query", schema: { type: "integer" } },
        ],
        responses: {
          "200": { description: "Member list" },
        },
      },
    },

    // ════════════════════════════════════════════════════════════════════════
    //  MESSAGES
    // ════════════════════════════════════════════════════════════════════════
    "/api/rooms/{roomId}/messages": {
      get: {
        tags: ["Messages"],
        summary: "Get room chat messages",
        security: [{ customerAuth: [] }, { shopkeeperAuth: [] }],
        parameters: [
          { name: "roomId", in: "path", required: true, schema: { type: "string" } },
          { name: "cursor", in: "query", schema: { type: "string" }, description: "Cursor for pagination" },
          { name: "limit", in: "query", schema: { type: "integer", default: 50 } },
        ],
        responses: {
          "200": { description: "Messages with cursor-based pagination" },
        },
      },
      post: {
        tags: ["Messages"],
        summary: "Send a message (REST fallback)",
        security: [{ customerAuth: [] }, { shopkeeperAuth: [] }],
        parameters: [
          { name: "roomId", in: "path", required: true, schema: { type: "string" } },
        ],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["text"],
                properties: {
                  text: { type: "string", maxLength: 2000 },
                },
              },
            },
          },
        },
        responses: {
          "201": { description: "Message created" },
        },
      },
    },

    // ════════════════════════════════════════════════════════════════════════
    //  NOTIFICATIONS — DESIGNS
    // ════════════════════════════════════════════════════════════════════════
    "/api/notifications/designs": {
      post: {
        tags: ["Notifications – Designs"],
        summary: "Create a new design",
        security: [{ shopkeeperAuth: [] }],
        requestBody: {
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  templateId: { type: "string" },
                },
              },
            },
          },
        },
        responses: {
          "201": { description: "Design created" },
        },
      },
      get: {
        tags: ["Notifications – Designs"],
        summary: "List own designs",
        security: [{ shopkeeperAuth: [] }],
        parameters: [
          { name: "page", in: "query", schema: { type: "integer" } },
          { name: "limit", in: "query", schema: { type: "integer" } },
          { name: "archived", in: "query", schema: { type: "boolean" } },
        ],
        responses: {
          "200": { description: "Design list" },
        },
      },
    },
    "/api/notifications/designs/{id}": {
      get: {
        tags: ["Notifications – Designs"],
        summary: "Get a design with current version",
        security: [{ shopkeeperAuth: [] }],
        parameters: [
          { name: "id", in: "path", required: true, schema: { type: "string" } },
        ],
        responses: {
          "200": { description: "Design + version" },
        },
      },
      patch: {
        tags: ["Notifications – Designs"],
        summary: "Autosave design JSON",
        security: [{ shopkeeperAuth: [] }],
        parameters: [
          { name: "id", in: "path", required: true, schema: { type: "string" } },
        ],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { type: "object", description: "Design document JSON" },
            },
          },
        },
        responses: {
          "200": { description: "Saved" },
        },
      },
    },
    "/api/notifications/designs/{id}/duplicate": {
      post: {
        tags: ["Notifications – Designs"],
        summary: "Duplicate a design",
        security: [{ shopkeeperAuth: [] }],
        parameters: [
          { name: "id", in: "path", required: true, schema: { type: "string" } },
        ],
        responses: {
          "201": { description: "Duplicated design" },
        },
      },
    },
    "/api/notifications/designs/{id}/versions": {
      post: {
        tags: ["Notifications – Designs"],
        summary: "Snapshot a named version",
        security: [{ shopkeeperAuth: [] }],
        parameters: [
          { name: "id", in: "path", required: true, schema: { type: "string" } },
        ],
        responses: {
          "201": { description: "Version created" },
        },
      },
    },
    "/api/notifications/designs/{id}/archive": {
      post: {
        tags: ["Notifications – Designs"],
        summary: "Archive a design",
        security: [{ shopkeeperAuth: [] }],
        parameters: [
          { name: "id", in: "path", required: true, schema: { type: "string" } },
        ],
        responses: {
          "200": { description: "Archived" },
        },
      },
    },
    "/api/notifications/designs/{id}/restore": {
      post: {
        tags: ["Notifications – Designs"],
        summary: "Restore an archived design",
        security: [{ shopkeeperAuth: [] }],
        parameters: [
          { name: "id", in: "path", required: true, schema: { type: "string" } },
        ],
        responses: {
          "200": { description: "Restored" },
        },
      },
    },

    // ════════════════════════════════════════════════════════════════════════
    //  NOTIFICATIONS — ASSETS
    // ════════════════════════════════════════════════════════════════════════
    "/api/notifications/assets": {
      post: {
        tags: ["Notifications – Assets"],
        summary: "Upload an image asset",
        security: [{ shopkeeperAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["image"],
                properties: {
                  image: { type: "string", description: "Base64-encoded image" },
                  name: { type: "string" },
                },
              },
            },
          },
        },
        responses: {
          "201": { description: "Asset uploaded" },
        },
      },
      get: {
        tags: ["Notifications – Assets"],
        summary: "List own assets",
        security: [{ shopkeeperAuth: [] }],
        responses: {
          "200": { description: "Asset list" },
        },
      },
    },
    "/api/notifications/stock-images": {
      get: {
        tags: ["Notifications – Assets"],
        summary: "Search stock photos (Pexels/Unsplash)",
        security: [{ shopkeeperAuth: [] }],
        parameters: [
          { name: "q", in: "query", required: true, schema: { type: "string" } },
          { name: "page", in: "query", schema: { type: "integer" } },
          { name: "perPage", in: "query", schema: { type: "integer" } },
        ],
        responses: {
          "200": { description: "Stock image results" },
        },
      },
    },

    // ════════════════════════════════════════════════════════════════════════
    //  NOTIFICATIONS — TEMPLATES
    // ════════════════════════════════════════════════════════════════════════
    "/api/notifications/templates": {
      get: {
        tags: ["Notifications – Templates"],
        summary: "Browse template catalog",
        security: [{ shopkeeperAuth: [] }],
        parameters: [
          { name: "categoryId", in: "query", schema: { type: "string" } },
          { name: "q", in: "query", schema: { type: "string" } },
          { name: "sort", in: "query", schema: { type: "string" } },
          { name: "page", in: "query", schema: { type: "integer" } },
          { name: "limit", in: "query", schema: { type: "integer" } },
        ],
        responses: {
          "200": { description: "Template list" },
        },
      },
    },
    "/api/notifications/templates/{id}": {
      get: {
        tags: ["Notifications – Templates"],
        summary: "Get a template",
        security: [{ shopkeeperAuth: [] }],
        parameters: [
          { name: "id", in: "path", required: true, schema: { type: "string" } },
        ],
        responses: {
          "200": { description: "Template details" },
        },
      },
    },
    "/api/notifications/templates/{id}/use": {
      post: {
        tags: ["Notifications – Templates"],
        summary: "Clone template into an owned design",
        security: [{ shopkeeperAuth: [] }],
        parameters: [
          { name: "id", in: "path", required: true, schema: { type: "string" } },
        ],
        responses: {
          "201": { description: "Design created from template" },
        },
      },
    },

    // ════════════════════════════════════════════════════════════════════════
    //  NOTIFICATIONS — CATALOG
    // ════════════════════════════════════════════════════════════════════════
    "/api/notifications/animations": {
      get: {
        tags: ["Notifications – Catalog"],
        summary: "List animations (plan-annotated)",
        security: [{ shopkeeperAuth: [] }],
        responses: {
          "200": { description: "Animation list" },
        },
      },
    },
    "/api/notifications/categories": {
      get: {
        tags: ["Notifications – Catalog"],
        summary: "List notification categories",
        security: [{ shopkeeperAuth: [] }],
        responses: {
          "200": { description: "Category list" },
        },
      },
    },
    "/api/notifications/capabilities": {
      get: {
        tags: ["Notifications – Catalog"],
        summary: "Plan-derived feature flags",
        security: [{ shopkeeperAuth: [] }],
        responses: {
          "200": { description: "Capability flags" },
        },
      },
    },

    // ════════════════════════════════════════════════════════════════════════
    //  NOTIFICATIONS — PREFERENCES
    // ════════════════════════════════════════════════════════════════════════
    "/api/notifications/preferences": {
      get: {
        tags: ["Notifications – Preferences"],
        summary: "Get shopkeeper notification preferences",
        security: [{ shopkeeperAuth: [] }],
        responses: {
          "200": { description: "Preferences object" },
        },
      },
      put: {
        tags: ["Notifications – Preferences"],
        summary: "Save notification preferences",
        security: [{ shopkeeperAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  defaultTimezone: { type: "string" },
                },
              },
            },
          },
        },
        responses: {
          "200": { description: "Preferences saved" },
        },
      },
    },

    // ════════════════════════════════════════════════════════════════════════
    //  NOTIFICATIONS — VALIDATION
    // ════════════════════════════════════════════════════════════════════════
    "/api/notifications/validate-design": {
      post: {
        tags: ["Notifications – Designs"],
        summary: "Validate a design document",
        security: [{ shopkeeperAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { type: "object", description: "Design document to validate" },
            },
          },
        },
        responses: {
          "200": { description: "Validation result" },
        },
      },
    },

    // ════════════════════════════════════════════════════════════════════════
    //  NOTIFICATIONS — SEND
    // ════════════════════════════════════════════════════════════════════════
    "/api/notifications/send": {
      post: {
        tags: ["Notifications – Send"],
        summary: "Send a notification to room members",
        security: [{ shopkeeperAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["designId"],
                properties: {
                  designId: { type: "string" },
                },
              },
            },
          },
        },
        responses: {
          "200": { description: "Send dispatched" },
        },
      },
    },
    "/api/notifications/sends": {
      get: {
        tags: ["Notifications – Send"],
        summary: "Send history with delivery analytics",
        security: [{ shopkeeperAuth: [] }],
        parameters: [
          { name: "page", in: "query", schema: { type: "integer" } },
          { name: "limit", in: "query", schema: { type: "integer" } },
        ],
        responses: {
          "200": { description: "Send history list" },
        },
      },
    },
    "/api/notifications/analytics": {
      get: {
        tags: ["Notifications – Send"],
        summary: "Notification analytics",
        security: [{ shopkeeperAuth: [] }],
        responses: {
          "200": { description: "Analytics data" },
        },
      },
    },

    // ════════════════════════════════════════════════════════════════════════
    //  NOTIFICATIONS — SCHEDULES
    // ════════════════════════════════════════════════════════════════════════
    "/api/notifications/schedules": {
      post: {
        tags: ["Notifications – Schedules"],
        summary: "Schedule a notification send",
        security: [{ shopkeeperAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["designId", "sendAt"],
                properties: {
                  designId: { type: "string" },
                  sendAt: { type: "string", format: "date-time" },
                  recurring: { type: "boolean" },
                  cronExpression: { type: "string" },
                },
              },
            },
          },
        },
        responses: {
          "201": { description: "Schedule created" },
        },
      },
      get: {
        tags: ["Notifications – Schedules"],
        summary: "List schedules",
        security: [{ shopkeeperAuth: [] }],
        parameters: [
          { name: "state", in: "query", schema: { type: "string", enum: ["upcoming", "completed"] } },
        ],
        responses: {
          "200": { description: "Schedule list" },
        },
      },
    },
    "/api/notifications/schedules/{id}": {
      patch: {
        tags: ["Notifications – Schedules"],
        summary: "Pause or resume a schedule",
        security: [{ shopkeeperAuth: [] }],
        parameters: [
          { name: "id", in: "path", required: true, schema: { type: "string" } },
        ],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["status"],
                properties: {
                  status: { type: "string", enum: ["paused", "active"] },
                },
              },
            },
          },
        },
        responses: {
          "200": { description: "Schedule updated" },
        },
      },
      delete: {
        tags: ["Notifications – Schedules"],
        summary: "Cancel a schedule",
        security: [{ shopkeeperAuth: [] }],
        parameters: [
          { name: "id", in: "path", required: true, schema: { type: "string" } },
        ],
        responses: {
          "200": { description: "Schedule cancelled" },
        },
      },
    },

    // ════════════════════════════════════════════════════════════════════════
    //  NOTIFICATIONS — DELIVERY (customer-facing)
    // ════════════════════════════════════════════════════════════════════════
    "/api/notifications/feed": {
      get: {
        tags: ["Notifications – Delivery"],
        summary: "Customer notification feed",
        security: [{ customerAuth: [] }],
        parameters: [
          { name: "cursor", in: "query", schema: { type: "string" } },
          { name: "limit", in: "query", schema: { type: "integer" } },
        ],
        responses: {
          "200": { description: "Notification feed with cursor" },
        },
      },
    },
    "/api/notifications/sends/{id}/design": {
      get: {
        tags: ["Notifications – Delivery"],
        summary: "Get the design for a received notification",
        security: [{ customerAuth: [] }],
        parameters: [
          { name: "id", in: "path", required: true, schema: { type: "string" } },
        ],
        responses: {
          "200": { description: "Design JSON" },
        },
      },
    },
    "/api/notifications/receipts": {
      post: {
        tags: ["Notifications – Delivery"],
        summary: "Report delivery receipt (device callback)",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["sendId", "event"],
                properties: {
                  sendId: { type: "string" },
                  event: { type: "string", enum: ["delivered", "opened", "dismissed"] },
                  token: { type: "string" },
                },
              },
            },
          },
        },
        responses: {
          "204": { description: "Receipt recorded" },
        },
      },
    },

    // ════════════════════════════════════════════════════════════════════════
    //  PUBLIC
    // ════════════════════════════════════════════════════════════════════════
    "/api/public/contact": {
      post: {
        tags: ["Public"],
        summary: "Submit contact form",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["name", "email", "message"],
                properties: {
                  name: { type: "string" },
                  email: { type: "string", format: "email" },
                  message: { type: "string" },
                },
              },
            },
          },
        },
        responses: {
          "200": { description: "Message sent" },
        },
      },
    },
    "/api/public/newsletter": {
      post: {
        tags: ["Public"],
        summary: "Subscribe to newsletter",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["email"],
                properties: {
                  email: { type: "string", format: "email" },
                },
              },
            },
          },
        },
        responses: {
          "200": { description: "Subscribed" },
        },
      },
    },
    "/api/public/newsletter/unsubscribe": {
      post: {
        tags: ["Public"],
        summary: "Unsubscribe from newsletter",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["email"],
                properties: {
                  email: { type: "string", format: "email" },
                },
              },
            },
          },
        },
        responses: {
          "200": { description: "Unsubscribed" },
        },
      },
    },
    "/api/public/notification-images/{sendId}": {
      get: {
        tags: ["Public"],
        summary: "Get notification image source (for OS toast)",
        parameters: [
          { name: "sendId", in: "path", required: true, schema: { type: "string" } },
        ],
        responses: {
          "200": { description: "PNG image" },
        },
      },
    },
    "/api/public/stats": {
      get: {
        tags: ["Public"],
        summary: "Public platform statistics",
        responses: {
          "200": { description: "Stats object" },
        },
      },
    },

    // ════════════════════════════════════════════════════════════════════════
    //  CLIENT ERRORS
    // ════════════════════════════════════════════════════════════════════════
    "/api/client-errors": {
      post: {
        tags: ["Client Errors"],
        summary: "Report a frontend error",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["message"],
                properties: {
                  message: { type: "string", maxLength: 300 },
                  stack: { type: "string", maxLength: 2000 },
                  path: { type: "string", maxLength: 200 },
                  kind: { type: "string", enum: ["error", "unhandledrejection", "boundary"] },
                },
              },
            },
          },
        },
        responses: {
          "204": { description: "Error recorded" },
        },
      },
    },

    // ════════════════════════════════════════════════════════════════════════
    //  OPS
    // ════════════════════════════════════════════════════════════════════════
    "/healthz": {
      get: {
        tags: ["Ops"],
        summary: "Liveness check",
        responses: {
          "200": { description: '{ status: "ok" }' },
        },
      },
    },
    "/readyz": {
      get: {
        tags: ["Ops"],
        summary: "Readiness check (DB + cache)",
        responses: {
          "200": { description: "All checks pass" },
          "503": { description: "Database or cache down" },
        },
      },
    },
    "/metrics": {
      get: {
        tags: ["Ops"],
        summary: "Prometheus metrics",
        security: [{ shopkeeperAuth: [] }],
        parameters: [
          {
            name: "Authorization",
            in: "header",
            required: true,
            schema: { type: "string" },
            description: "Bearer METRICS_TOKEN",
          },
        ],
        responses: {
          "200": { description: "Prometheus text format" },
          "401": { description: "Invalid token" },
        },
      },
    },
  },
} as const;
