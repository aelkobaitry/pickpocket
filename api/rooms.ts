import { getSql } from '../server/db.js'
import { rooms } from '../server/endpoints.js'
import { serve } from '../server/http.js'

export default {
  fetch: (request: Request) => serve(request, 'GET', (input) => rooms(getSql(), input)),
}
