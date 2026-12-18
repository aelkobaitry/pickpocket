import { getSql } from '../server/db.js'
import { leave } from '../server/endpoints.js'
import { serve } from '../server/http.js'

export default {
  fetch: (request: Request) => serve(request, 'POST', (input) => leave(getSql(), input)),
}
