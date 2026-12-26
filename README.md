The workflow every project here runs. It opens a pull request's page in Chrome, merges it if it works, publishes it with GitHub Pages and tells [OpenToken](https://opentoken2.vercel.app).

Code from a pull request only runs in `check.yml`, which can read public files and nothing else. `publish.yml` merges and publishes, and never runs it.
