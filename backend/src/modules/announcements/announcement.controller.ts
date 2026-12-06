import { Response, NextFunction } from 'express';
import { AuthRequest } from '../../middleware/auth';
import prisma from '../../config/database';
import { sendSuccess, sendError } from '../../utils/apiResponse';
import { getIO } from '../../config/socket';
import { sendEmail } from '../../utils/email';
import { withCache, invalidatePattern } from '../../utils/cache';
import { notificationCategoryEnabled, notifyUsers } from '../../utils/inAppNotifications';

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, character => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[character]!));
}

export async function list(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const role = req.user!.role;
    const requestedAudience = role === 'ADMIN' ? (req.query.audience as string) || '' : role;
    const announcements = await withCache(`announcements:${role}:${req.user!.id}:${requestedAudience}`, 60, async () => {
      const where: any = {};
      where.OR = [{ expiresAt: null }, { expiresAt: { gt: new Date() } }];
      if (role === 'ADMIN') {
        if (requestedAudience) where.audience = { has: requestedAudience };
      } else {
        where.AND = [{ OR: [{ audience: { has: role } }, { authorId: req.user!.id }] }];
      }
      return prisma.announcement.findMany({
        where,
        include: { author: { select: { name: true, role: true, avatar: true } } },
        orderBy: [{ pinned: 'desc' }, { createdAt: 'desc' }],
      });
    });
    return sendSuccess(res, announcements);
  } catch (err) { next(err); }
}

export async function create(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const { title, content, audience, pinned, expiresAt, sendEmail: doEmail } = req.body;

    const validRoles = ['ADMIN', 'TEACHER', 'STUDENT', 'PARENT'];
    if (typeof title !== 'string' || !title.trim() || title.length > 120 || typeof content !== 'string' || !content.trim() || content.length > 5000) {
      return sendError(res, 'Enter a title and announcement (up to 120 and 5,000 characters)', 400);
    }
    if (!Array.isArray(audience) || !audience.length || audience.some((role: unknown) => !validRoles.includes(String(role)))) {
      return sendError(res, 'Choose at least one valid audience', 400);
    }
    if (pinned !== undefined && typeof pinned !== 'boolean') return sendError(res, 'Pin status must be true or false', 400);
    const parsedExpiresAt = expiresAt ? new Date(expiresAt) : null;
    if (expiresAt && Number.isNaN(parsedExpiresAt!.getTime())) return sendError(res, 'Choose a valid announcement expiry date', 400);

    const announcement = await prisma.announcement.create({
      data: { title: title.trim(), content: content.trim(), audience, pinned: req.user!.role === 'ADMIN' ? (pinned ?? false) : false, authorId: req.user!.id, expiresAt: parsedExpiresAt },
      include: { author: { select: { name: true, role: true } } },
    });

    const users = audience?.length ? await prisma.user.findMany({
      where: { role: { in: audience } },
      select: { id: true, email: true, notificationPreferences: true },
    }) : [];
    const recipients = users.filter(user => notificationCategoryEnabled(user.notificationPreferences, 'announcements'));
    await notifyUsers(recipients.map(user => user.id), 'New announcement', `${title.trim()}: ${content.trim()}`, 'announcements');

    // Deliver in real time only to users who have announcements enabled.
    try {
      const io = getIO();
      recipients.forEach(user => io.to(`user:${user.id}`).emit('announcement:new', announcement));
    } catch { /* The announcement and in-app notice are already saved. */ }

    // Optionally send email broadcast
    if (doEmail && audience?.length) {
      await Promise.allSettled(
        recipients.map(u => sendEmail({ to: u.email, subject: `Notice: ${title.trim()}`, html: `<h2>${escapeHtml(title.trim())}</h2><p>${escapeHtml(content.trim()).replace(/\r?\n/g, '<br>')}</p>` }))
      );
    }

    await invalidatePattern('announcements:*');
    return sendSuccess(res, announcement, 'Announcement created', 201);
  } catch (err) { next(err); }
}

export async function getOne(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const announcement = await prisma.announcement.findUnique({
      where: { id: req.params.id },
      include: { author: { select: { name: true, role: true, avatar: true } } },
    });
    if (!announcement || (req.user!.role !== 'ADMIN' && announcement.authorId !== req.user!.id && !announcement.audience.includes(req.user!.role))) return sendError(res, 'Announcement not found', 404);
    return sendSuccess(res, announcement);
  } catch (err) { next(err); }
}

export async function update(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    if (req.user!.role !== 'ADMIN') {
      const current = await prisma.announcement.findUnique({ where: { id: req.params.id }, select: { authorId: true } });
      if (!current || current.authorId !== req.user!.id) return sendError(res, 'Announcement not found', 404);
    }

    const { title, content, audience, expiresAt, pinned } = req.body;
    const data: any = {};
    if (title !== undefined) {
      if (typeof title !== 'string' || !title.trim() || title.length > 120) return sendError(res, 'Enter a title up to 120 characters', 400);
      data.title = title.trim();
    }
    if (content !== undefined) {
      if (typeof content !== 'string' || !content.trim() || content.length > 5000) return sendError(res, 'Enter announcement content up to 5,000 characters', 400);
      data.content = content.trim();
    }
    if (audience !== undefined) {
      const validRoles = ['ADMIN', 'TEACHER', 'STUDENT', 'PARENT'];
      if (!Array.isArray(audience) || !audience.length || audience.some((role: unknown) => !validRoles.includes(String(role)))) {
        return sendError(res, 'Choose at least one valid audience', 400);
      }
      data.audience = audience;
    }
    if (expiresAt !== undefined) {
      const parsedExpiresAt = expiresAt ? new Date(expiresAt) : null;
      if (expiresAt && Number.isNaN(parsedExpiresAt!.getTime())) return sendError(res, 'Choose a valid announcement expiry date', 400);
      data.expiresAt = parsedExpiresAt;
    }
    if (pinned !== undefined && req.user!.role === 'ADMIN') {
      if (typeof pinned !== 'boolean') return sendError(res, 'Pin status must be true or false', 400);
      data.pinned = pinned;
    }
    if (!Object.keys(data).length) return sendError(res, 'Provide at least one announcement field to update', 400);

    const announcement = await prisma.announcement.update({
      where: { id: req.params.id },
      data,
    });
    await invalidatePattern('announcements:*');
    return sendSuccess(res, announcement);
  } catch (err) { next(err); }
}

export async function remove(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    await prisma.announcement.delete({ where: { id: req.params.id } });
    await invalidatePattern('announcements:*');
    return sendSuccess(res, null, 'Deleted');
  } catch (err) { next(err); }
}

export async function togglePin(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const current = await prisma.announcement.findUniqueOrThrow({ where: { id: req.params.id } });
    const updated = await prisma.announcement.update({
      where: { id: req.params.id },
      data: { pinned: !current.pinned },
    });
    await invalidatePattern('announcements:*');
    return sendSuccess(res, updated, `Announcement ${updated.pinned ? 'pinned' : 'unpinned'}`);
  } catch (err) { next(err); }
}
