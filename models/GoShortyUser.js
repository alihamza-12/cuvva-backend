const mongoose = require("mongoose");
const User = require("./User");

// Reuse Cuvva's field validation and password-hashing hooks without altering
// its model, collection, records, authentication or policy references.
const goShortyUserSchema = User.schema.clone();
goShortyUserSchema.add({
  clientReference: { type: String, immutable: true, match: /^\d{8}\/001$/ },
  authVersion: { type: Number, default: 0, min: 0 },
  project: { type: String, enum: ["goshorty"], required: true, default: "goshorty", immutable: true },
});

goShortyUserSchema.index({ clientReference: 1 }, { unique: true, partialFilterExpression: { clientReference: { $type: "string" } } });

module.exports = mongoose.models.GoShortyUser || mongoose.model("GoShortyUser", goShortyUserSchema, "goshorty_users");
