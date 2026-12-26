The workflow every project here runs. It opens a pull request's page in Chrome, merges it if it works, publishes it with GitHub Pages and tells [OpenToken](https://opentoken2.vercel.app).

Code from a pull request only runs in the `check` job, which can read and nothing else.
