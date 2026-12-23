import { Request, Response } from "express";
import Review from "../models/review";
import User from "../models/user";

/**
 * Public: list approved reviews (featured first, then newest) + summary stats.
 */
export const getPublicReviews = async (req: Request, res: Response) => {
  try {
    const rawLimit = Number(req.query.limit);
    const limit =
      Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(Math.floor(rawLimit), 100) : 50;

    const [reviews, stats] = await Promise.all([
      Review.find({ status: "approved" })
        .sort({ featured: -1, createdAt: -1 })
        .limit(limit)
        .select(
          "authorName shopName areaName serviceType score riderScore comment verifiedOrder featured createdAt"
        )
        .lean(),
      Review.aggregate([
        { $match: { status: "approved" } },
        {
          $group: {
            _id: null,
            totalCount: { $sum: 1 },
            averageScore: { $avg: "$score" },
          },
        },
      ]),
    ]);

    const summary = stats[0] || { totalCount: 0, averageScore: 0 };

    return res.json({
      reviews,
      totalCount: summary.totalCount,
      averageScore: summary.totalCount
        ? Math.round(summary.averageScore * 10) / 10
        : 0,
    });
  } catch (err) {
    console.error("getPublicReviews error:", err);
    return res.status(500).json({ message: "Could not load reviews" });
  }
};

/**
 * Public (or signed-in): submit a standalone review. Starts as `pending`
 * until approved by a superadmin.
 */
export const createPublicReview = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).userId as string | undefined;
    const {
      authorName: rawAuthorName,
      score: rawScore,
      comment: rawComment,
      areaName,
      serviceType,
    } = req.body as {
      authorName?: string;
      score?: number;
      comment?: string;
      areaName?: string;
      serviceType?: string;
    };

    const score = Number(rawScore);
    if (!Number.isInteger(score) || score < 1 || score > 5) {
      return res.status(400).json({ message: "Please choose a rating between 1 and 5 stars." });
    }

    const comment = typeof rawComment === "string" ? rawComment.trim() : "";
    if (comment.length < 5) {
      return res.status(400).json({ message: "Please write at least 5 characters for your review." });
    }
    if (comment.length > 1000) {
      return res.status(400).json({ message: "Review must be 1000 characters or fewer." });
    }

    let authorName = typeof rawAuthorName === "string" ? rawAuthorName.trim() : "";
    let resolvedArea = typeof areaName === "string" ? areaName.trim() : "";

    if (userId) {
      const user = await User.findById(userId).select("name areaName").lean();
      if (!authorName && user?.name) authorName = user.name;
      if (!resolvedArea && user?.areaName) resolvedArea = user.areaName;
    }

    if (!authorName) {
      return res.status(400).json({ message: "Please enter your name." });
    }

    const review = await Review.create({
      user: userId || null,
      authorName: authorName.slice(0, 80),
      areaName: resolvedArea ? resolvedArea.slice(0, 80) : undefined,
      serviceType:
        typeof serviceType === "string" && serviceType.trim()
          ? serviceType.trim().slice(0, 60)
          : undefined,
      score,
      comment,
      verifiedOrder: false,
      status: "pending",
    });

    return res.status(201).json({
      message: "Thank you! Your review has been submitted and will appear once approved.",
      review,
    });
  } catch (err) {
    console.error("createPublicReview error:", err);
    return res.status(500).json({ message: "Could not submit review" });
  }
};

/**
 * Admin: list reviews filtered by status + counts for each status tab.
 */
export const listAdminReviews = async (req: Request, res: Response) => {
  try {
    const statusParam = String(req.query.status || "all");
    const filter: Record<string, unknown> = {};
    if (["pending", "approved", "rejected"].includes(statusParam)) {
      filter.status = statusParam;
    }

    const [reviews, countRows] = await Promise.all([
      Review.find(filter)
        .sort({ createdAt: -1 })
        .limit(200)
        .lean(),
      Review.aggregate([{ $group: { _id: "$status", count: { $sum: 1 } } }]),
    ]);

    const counts = { pending: 0, approved: 0, rejected: 0, all: 0 };
    for (const row of countRows) {
      const key = row._id as "pending" | "approved" | "rejected";
      if (key === "pending" || key === "approved" || key === "rejected") {
        counts[key] = row.count;
        counts.all += row.count;
      }
    }

    return res.json({ reviews, counts });
  } catch (err) {
    console.error("listAdminReviews error:", err);
    return res.status(500).json({ message: "Could not load reviews" });
  }
};

/**
 * Admin: approve, reject, reset to pending, or toggle featured flag.
 */
export const moderateAdminReview = async (req: Request, res: Response) => {
  try {
    const { reviewId } = req.params;
    const { status, featured } = req.body as {
      status?: "pending" | "approved" | "rejected";
      featured?: boolean;
    };

    const review = await Review.findById(reviewId);
    if (!review) {
      return res.status(404).json({ message: "Review not found" });
    }

    if (status && ["pending", "approved", "rejected"].includes(status)) {
      review.status = status;
      review.reviewedBy = (req as any).userId || null;
      review.reviewedAt = new Date();
      if (status !== "approved") {
        review.featured = false;
      }
    }

    if (typeof featured === "boolean") {
      review.featured = featured;
    }

    await review.save();
    return res.json({ review });
  } catch (err) {
    console.error("moderateAdminReview error:", err);
    return res.status(500).json({ message: "Could not update review" });
  }
};

/**
 * Admin: permanently delete a review.
 */
export const deleteAdminReview = async (req: Request, res: Response) => {
  try {
    const { reviewId } = req.params;
    const deleted = await Review.findByIdAndDelete(reviewId);
    if (!deleted) {
      return res.status(404).json({ message: "Review not found" });
    }
    return res.json({ ok: true });
  } catch (err) {
    console.error("deleteAdminReview error:", err);
    return res.status(500).json({ message: "Could not delete review" });
  }
};
