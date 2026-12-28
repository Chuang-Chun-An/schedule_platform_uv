import unittest
from schedule_platform.xer import matches_project
from schedule_platform.sources import baseline_issue
from schedule_platform.server import attachment
from schedule_platform.offline import _block


class NetworkNames(unittest.TestCase):
    def test_identity(self):
        self.assertTrue(matches_project("DEMO04","DEMO04示範車站.2024.11.06"))
        for code in ["S-EX_ver.B_BL","S-EX_B_MR2607","S-EX_R1_MR2611","S-EX_ver.B_MR250630"]:
            self.assertTrue(matches_project("示範隧道",code))
            self.assertFalse(matches_project("DEMO04",code))
        for code in ["S-EX-other","S-EX_R1_MR2611X","DEMO04示範車站"]:
            self.assertFalse(matches_project("示範隧道",code))
        self.assertFalse(matches_project("DEMO04","DEMO04A.1"))

    def test_chinese(self):
        for project in ["示範洞道","示範隧道"]:
            self.assertIn(project,_block("overview-"+project,{}))
            self.assertIn("filename*=UTF-8",attachment(project+".csv"))
        with self.assertRaises(ValueError):
            _block("工程/越界",{})

    def test_baseline_exception(self):
        row=dict(id="EX.STR.010",start="2030-02-04",finish="2029-09-27")
        self.assertTrue(baseline_issue("DEMO04",row))
        self.assertIsNone(baseline_issue("DEMO03C",row))
        self.assertIsNone(baseline_issue("DEMO04",dict(row,finish="2030-09-27")))
