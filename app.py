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
        # st.Page("pages/kpi.py", title="Key Performance Indicators"),
        # st.Page("pages/decay_per_year.py", title="Decays per year"),
    ],
    "Trends": [
        st.Page("pages/decay_trends.py", title="Decay Trends"),
        st.Page("pages/era_comparision.py", title="Era Comparisions"),
        st.Page("pages/payload_vs_debris.py", title="Payload vs Debris Over Time"),
    ],
    "Orbital Mechanics": [
        st.Page("pages/orbit_types.py", title="Orbit Types"),
        st.Page("pages/lifetime_vs_altitude.py", title="Lifetime vs Altitude"),
        st.Page("pages/orbital_parameters.py", title="Orbital Parameters"),
    ],
    "Geopolitical Insights": [
        st.Page("pages/country_overview.py", title="Country Overview"),
        st.Page("pages/country_trends.py", title="Country Trends"),
        st.Page("pages/responsibility_showdown.py", title="Responsibility Showdown"),
    ],
    "Debris Assessment": [
        st.Page("pages/debris_growth.py", title="Debris Growth"),
        st.Page("pages/high_risk_regions.py", title="High Risk Regions"),
    ],
    "Object Type Analysis": [
        st.Page("pages/object_comparision.py", title="Object Type Comparision"),
        st.Page("pages/size_and_lifetime.py", title="Size and Lifetime"),
        st.Page("pages/mission_char.py", title="Mission Characteristics"),
    ],
    "Methodology": [
        st.Page("pages/data_sources.py", title="Data Sources & Limitations"),
        st.Page("pages/feature_engineering.py", title="Feature Engineering"),
    ],
    "Takeaways": [
        st.Page("pages/insights.py", title="Insight Summary"),
        st.Page("pages/why.py", title="Why it Matters"),
    ],
}


pg = st.navigation(pages, position="top")
pg.run()
