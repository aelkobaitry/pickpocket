import { getSql } from '../server/db.js'
import { tick } from '../server/endpoints.js'
import { serve } from '../server/http.js'

export default {
  fetch: (request: Request) => serve(request, 'POST', (input) => tick(getSql(), input)),
}
