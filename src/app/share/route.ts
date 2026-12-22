import { SHARED_ADDRESS } from "@/lib/shared-file";

/**
 * Files that other apps share end in the service worker, so nothing gets here.
 * Without one, the studio opens and says so. What was sent is not even read.
 */
export const POST = () =>
  new Response(null, { status: 303, headers: { Location: SHARED_ADDRESS } });
