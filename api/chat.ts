import { getSql } from '../server/db.js'
import { chat, say } from '../server/endpoints.js'
import { serve } from '../server/http.js'

export default {
  fetch: (request: Request) =>
    request.method === 'GET'
      ? serve(request, 'GET', (input) => chat(getSql(), input))
      : serve(request, 'POST', (input) => say(getSql(), input)),
}
