import { Router, json } from 'express'
import { z } from 'zod'
import type { BulkTagRequest, BulkTagResult } from '@crm/contracts'
import { writeTransaction } from '../lib/database.js'
import { contactFields, toContact } from './contact.js'

const id = z.string().trim().min(1).max(100)
const bulkSchema = z.strictObject({
  tagId: id,
  contactIds: z.array(id).min(1).max(25).refine(ids => new Set(ids).size === ids.length),
})

// Both single and bulk operations express desired membership. A retry changes only missing work.
async function setMembership({ contactIds, tagId }: BulkTagRequest, assigned: boolean, single: boolean) {
  return writeTransaction(async tx => {
    const tag = await tx.tag.findUnique({ where: { id: tagId } })
    if (!tag) return { code: 'TAG_NOT_FOUND', message: 'Tag not found.' }

    // Validate every target before writing anything. Read just the requested membership.
    const rows = await tx.contact.findMany({
      where: { id: { in: contactIds } },
      select: { id: true, tags: { where: { tagId }, select: { tagId: true } } },
    })
    if (rows.length !== contactIds.length) {
      return { code: 'CONTACT_NOT_FOUND', message: 'A selected contact no longer exists.' }
    }

    const changed = rows.filter(row => Boolean(row.tags.length) !== assigned).map(row => row.id)
    if (changed.length) {
      if (assigned) {
        await tx.contactTag.createMany({ data: changed.map(contactId => ({ contactId, tagId })) })
      } else {
        await tx.contactTag.deleteMany({ where: { contactId: { in: changed }, tagId } })
      }
      // Membership, version and history either all commit or all roll back.
      await tx.contact.updateMany({
        where: { id: { in: changed } }, data: { version: { increment: 1 } },
      })
      await tx.contactActivity.createMany({
        data: changed.map(contactId => ({
          contactId, type: assigned ? 'TAG_ADDED' : 'TAG_REMOVED', tagName: tag.name,
        })),
      })
    }

    if (single) {
      const row = await tx.contact.findUniqueOrThrow({ where: { id: contactIds[0]! }, select: contactFields })
      return toContact(row)
    }
    return { added: changed.length, alreadyAssigned: rows.length - changed.length } satisfies BulkTagResult
  })
}

export const tagRoutes = Router()

tagRoutes.post('/bulk-tags', json({ limit: '16kb' }), async (request, response) => {
  const parsed = bulkSchema.safeParse(request.body)
  if (!parsed.success) {
    response.status(400).json({ code: 'INVALID_SELECTION', message: 'Choose a tag and 1–25 distinct contacts.' })
    return
  }
  const result = await setMembership(parsed.data, true, false)
  response.status('code' in result ? 404 : 200).json(result)
})

// Only the requested join row can change. No request replaces the entire set of tags.
for (const method of ['put', 'delete'] as const) {
  tagRoutes[method]('/:id/tags/:tagId', async (request, response) => {
    const parsed = z.object({ id, tagId: id }).safeParse(request.params)
    if (!parsed.success) {
      response.status(400).json({ code: 'INVALID_TAG', message: 'Choose a valid contact and tag.' })
      return
    }
    const result = await setMembership({
      contactIds: [parsed.data.id], tagId: parsed.data.tagId,
    }, method === 'put', true)
    response.status('code' in result ? 404 : 200).json(result)
  })
}
