import streamlit as st

from pages import *

st.set_page_config(layout="wide")
st.markdown(
    """
<style>
/* Targets the main content container */
.stMainBlockContainer {
    padding-top: 3rem; 
    padding-bottom: 4rem;
    padding-left: 5rem;
    padding-right: 5rem;
}

</style>
""",
    unsafe_allow_html=True,
)
pages = {
    "Overview": [
        st.Page("pages/problem_statement.py", title="Problem Statement"),
    ],
}


pg = st.navigation(pages, position="top")
pg.run()
