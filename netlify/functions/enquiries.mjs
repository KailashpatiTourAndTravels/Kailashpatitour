import { getStore } from '@netlify/blobs';
import { createEnquiryHandler } from './enquiry-service.mjs';
import publishedDestinations from '../../data/destinations.published.json' with { type: 'json' };
import placesByState from '../../data/places.json' with { type: 'json' };
import { observe, log } from '../../lib/observe.mjs';

export const config = {
  path: '/.netlify/functions/enquiries',
  rateLimit: { windowLimit: 5, windowSize: 60, aggregateBy: 'ip', action: 'rate_limit' }
};

const store = getStore({ name: 'travel-enquiries', region: process.env.BLOBS_REGION || 'ap-southeast-1' });
const handler = observe('POST /api/enquiries', createEnquiryHandler({ store, destinations: publishedDestinations, placesByState, env: process.env }));

export default async request => {
  try { return await handler(request); }
  catch (error) {
    log('error', 'enquiry_endpoint_failed', { errorName: error?.name || 'UnknownError' });
    return new Response(JSON.stringify({ error: 'We could not save your enquiry right now. Please retry or call 9135839746.' }), {
      status: 503, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
    });
  }
};
