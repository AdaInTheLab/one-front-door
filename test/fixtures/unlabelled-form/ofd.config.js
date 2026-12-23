// An intentionally invalid site. One page is fine; the other has a form
// nobody can name and a picture nobody can hear. The build must refuse it,
// say which page, and say what to change. See test/gate.test.js.
export default {
  siteName: 'Unlabelled Form',
  siteUrl: 'https://invalid.example',
};
