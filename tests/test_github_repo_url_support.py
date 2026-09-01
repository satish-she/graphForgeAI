import unittest

from connectors.github_connector import extract_manifest_dependencies, parse_github_repo_url


class GithubRepoSupportTests(unittest.TestCase):
    def test_parse_public_repo_url(self):
        self.assertEqual(parse_github_repo_url("https://github.com/sshewale/5-years-of-love"), ("sshewale", "5-years-of-love"))

    def test_parse_owner_only_still_works(self):
        self.assertEqual(parse_github_repo_url("sshewale"), ("sshewale", None))

    def test_extract_manifest_dependencies_from_package_json_and_go_mod(self):
        pkg = '{"dependencies":{"react":"^18.2.0","lodash":"^4.17.0"},"devDependencies":{"vite":"^5.0.0"}}'
        gomod = 'module example.com/demo\n\ngo 1.22\n\nrequire (\n    github.com/gorilla/mux v1.8.1\n    github.com/stretchr/testify v1.9.0\n)\n'

        self.assertEqual(extract_manifest_dependencies("package.json", pkg), ["react", "lodash", "vite"])
        self.assertEqual(extract_manifest_dependencies("go.mod", gomod), ["github.com/gorilla/mux", "github.com/stretchr/testify"])


if __name__ == "__main__":
    unittest.main()
