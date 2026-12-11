import { z } from 'zod';
import contract from '../contracts/smoke-v1.json';

export const smokeJob = z.object({
  name: z.literal(contract.name),
  data: z.object({ requestId: z.uuid() }).strict(),
});
