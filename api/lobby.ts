import { getSql } from '../server/db.js'
import { lobby } from '../server/endpoints.js'
import { serve } from '../server/http.js'

export default {
  fetch: (request: Request) => serve(request, 'POST', (input) => lobby(getSql(), input)),
}
