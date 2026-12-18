import { getSql } from '../server/db.js'
import { view } from '../server/endpoints.js'
import { serve } from '../server/http.js'

export default {
  fetch: (request: Request) => serve(request, 'GET', (input) => view(getSql(), input)),
}
