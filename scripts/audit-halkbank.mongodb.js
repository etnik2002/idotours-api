// Run in mongosh against the application's database. Read only.
// Check bank settlement separately before issuing tickets or refunds.
db.pendingpayments.aggregate([
  { $match: { provider: "Halkbank", status: { $ne: "approved" } } },
  { $lookup: {
    from: "bookings", localField: "orderId", foreignField: "metadata.payment_intent_id",
    as: "existing"
  } },
  { $project: {
    _id: 0, orderId: 1, createdAt: 1, status: 1,
    reportedResponse: { $ifNull: ["$bankResponse.Response", "$bankResponse.response"] },
    invalidHash: { $eq: ["$failureMessage", "Invalid Halkbank callback hash"] },
    expectedTickets: { $size: "$bookingRequests" }, existingBookings: "$existing._id"
  } },
  { $sort: { createdAt: -1 } }
]).forEach(row => printjson(row));
