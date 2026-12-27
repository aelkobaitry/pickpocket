import { getSql } from '../server/db.js'
import { create } from '../server/endpoints.js'
import { serve } from '../server/http.js'

export default {
  fetch: (request: Request) => serve(request, 'POST', (input) => create(getSql(), input)),
}
