import { http, HttpResponse, type HttpHandler } from 'msw';

/** What the top bar of every signed-in page reads. A test that is about it sets its own. */
export const handlers: HttpHandler[] = [
  http.get(`${import.meta.env.VITE_API_URL}/me/notifications`, () =>
    HttpResponse.json({ notifications: [], unreadCount: 0 }),
  ),
];
