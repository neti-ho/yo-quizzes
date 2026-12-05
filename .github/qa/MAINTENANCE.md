# Site maintenance
- Public static site. Do not add identifiable or clinical data, credentials, tracking, or a contact endpoint without a separate privacy/security review.
- The three pages use strict hash-based script CSP. Update the SHA-256 base64 digest of the exact UTF-8 script body whenever it changes. The QR library's embedded bytes are pinned by the static test and carry its MIT notice; review provenance and vulnerabilities before any upgrade.
- The public URLs do not contain questionnaire answers or scores. The quiz uses browser memory only. Share links are canonical.
- Run `python3 .github/qa/check.py` after code edits. The GitHub Actions workflow runs static and browser checks; it is not a substitute for manual testing with NVDA/VoiceOver, zoom, forced colors and real devices.
- Before publishing: confirm the site works over HTTPS, inspect actual response headers and network activity during a complete quiz, and confirm both manual and optional automatic navigation, including keyboard and screen-reader focus.
- GitHub Pages does not offer arbitrary custom HTTP response headers in the HTML source. Review actual headers; `frame-ancestors` must be sent as an HTTP response header, not a meta CSP directive.
- Recovery: use the GitHub history and revert the offending commit through a reviewed pull request, then verify Pages deployment and repeat the smoke tests. Do not rewrite public history to conceal a credential; revoke/rotate a credential first and follow GitHub's removal procedure.
- The contact form remains out of scope. Do not claim full legal conformity based only on automated checks.
