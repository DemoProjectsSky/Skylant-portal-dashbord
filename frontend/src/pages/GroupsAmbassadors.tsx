import { useLiveRefresh } from "../hooks/useLiveRefresh";
import ReferralShareModal from "../components/referral/ReferralShareModal";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  ExternalLink,
  MoreHorizontal,
  Pause,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Share2,
  Trash2,
  Users,
  X,
} from "lucide-react";
import {
  createGroup,
  deleteGroup,
  getGroups,
  getRegistrations,
  updateGroup,
  type GroupRecord,
} from "../lib/groupsApi";
<<<<<<< HEAD
import { studentContact, studentStudy, type StudentRecord } from "../lib/groupsApi";
=======
>>>>>>> origin/main
import "./groups.css";

const courses = [
  "Full Stack Development",
  "Data Science",
  "AI/ML",
  "Python",
  "Java",
  "Web Development",
  "Other",
];

const initialForm = {
  groupName: "",
  collegeName: "",
  collegeLocation: "",
  ambassador: {
    name: "",
    mobile: "",
    email: "",
  },
  program: "Training" as GroupRecord["program"],
  course: courses[0],
  batch: "",
  mode: "Offline" as GroupRecord["mode"],
  expectedStudents: 30,
  whatsappGroupLink: "",
  description: "",
  campaignStartDate: "",
  campaignEndDate: "",
  status: "Active" as GroupRecord["status"],
};

function formatDate(value?: string) {
  return value
    ? new Date(value).toLocaleDateString()
    : "Not set";
}

export default function GroupsAmbassadors() {
  const [groups, setGroups] = useState<GroupRecord[]>([]);

  const [filters, setFilters] = useState({
    search: "",
    salesMember: "",
    program: "",
    course: "",
    status: "",
    date: "",
  });

  const [form, setForm] = useState(initialForm);
  const [editing, setEditing] = useState<GroupRecord | null>(null);
  const [draftGroup, setDraftGroup] = useState<GroupRecord | null>(null);

<<<<<<< HEAD
  const [registrations, setRegistrations] = useState<StudentRecord[]>([]);
=======
  const [registrations, setRegistrations] = useState<
    Array<{
      _id: string;
      fullName?: string;
      name?: string;
      email?: string;
      phone?: string;
    }>
  >([]);
>>>>>>> origin/main

  const [modal, setModal] = useState<
    "form" | "draft" | "registrations" | null
  >(null);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const loadGroups = async (silent = false) => {
    if (!silent) setLoading(true);
    setError("");

    try {
      setGroups(await getGroups(filters));
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Unable to load groups"
      );
    } finally {
      setLoading(false);
    }
  };
  useLiveRefresh(() => void loadGroups(true));

  useEffect(() => {
    const timer = window.setTimeout(() => {
      getGroups()
        .then(setGroups)
        .catch((requestError) =>
          setError(
            requestError instanceof Error
              ? requestError.message
              : "Unable to load groups"
          )
        )
        .finally(() => setLoading(false));
    }, 0);

    return () => window.clearTimeout(timer);
  }, []);

  const totalRegistrations = useMemo(
    () =>
      groups.reduce(
        (sum, group) => sum + group.registrations,
        0
      ),
    [groups]
  );

  const setField = (
    field: string,
    value: string | number
  ) => {
    setForm((current) => ({
      ...current,
      [field]: value,
    }));
  };

  const setAmbassador = (
    field: string,
    value: string
  ) => {
    setForm((current) => ({
      ...current,
      ambassador: {
        ...current.ambassador,
        [field]: value,
      },
    }));
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();

    setSaving(true);
    setError("");

    try {
      if (editing) {
        await updateGroup(editing._id, form);
      } else {
        await createGroup(form);
      }

      setModal(null);
      setEditing(null);
      setForm(initialForm);

      setMessage(
        editing
          ? "Group updated successfully."
          : "Group created successfully."
      );

      await loadGroups();
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Unable to save group"
      );
    } finally {
      setSaving(false);
    }
  };

  const openEdit = (group: GroupRecord) => {
    setEditing(group);

    setForm({
      ...initialForm,
      ...group,
      ambassador: {
        ...initialForm.ambassador,
        ...group.ambassador,
      },
      expectedStudents: group.expectedStudents,
    });

    setModal("form");
  };

  const remove = async (group: GroupRecord) => {
    if (
      !window.confirm(
        `Delete ${group.groupName}? This cannot be undone.`
      )
    ) {
      return;
    }

    try {
      await deleteGroup(group._id);
      setMessage("Group deleted successfully.");
      await loadGroups();
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Unable to delete group"
      );
    }
  };

  const pause = async (group: GroupRecord) => {
    try {
      await updateGroup(group._id, {
        status:
          group.status === "Paused"
            ? "Active"
            : "Paused",
      });

      await loadGroups();
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Unable to update group"
      );
    }
  };

  const openRegistrations = async (
    group: GroupRecord
  ) => {
    try {
      setRegistrations(
        await getRegistrations(group._id)
      );

      setDraftGroup(group);
      setModal("registrations");
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Unable to load registrations"
      );
    }
  };

  return (
    <div className="groups-page">

      {/* ================= HEADER ================= */}

      <div className="groups-heading">
        <div>
          <span className="page-kicker">
            SALES WORKSPACE
          </span>

          <h2>
            Groups &amp; Campus Ambassadors
          </h2>

          <p>
            Manage college groups, campus ambassadors,
            referral links and student registrations.
          </p>
        </div>

        <div className="groups-heading-actions">
          <span className="live-status">
            <i /> Live
          </span>

          <button
            className="secondary-button"
            onClick={() => void loadGroups()}
            disabled={loading}
          >
            <RefreshCw size={16} />
            Refresh
          </button>

          <button
            className="primary-button"
            onClick={() => {
              setEditing(null);
              setForm(initialForm);
              setModal("form");
            }}
          >
            <Plus size={17} />
            Create Group
          </button>
        </div>
      </div>

      {/* ================= ALERTS ================= */}

      {message ? (
        <div className="groups-alert success">
          {message}
        </div>
      ) : null}

      {error ? (
        <div className="groups-alert error">
          {error}
        </div>
      ) : null}

      {/* ================= FILTERS ================= */}

      <section className="groups-filter panel">
        <div className="groups-filter-title">
          <div>
            <h3>Filter groups</h3>

            <span>
              {groups.length} groups ·{" "}
              {totalRegistrations} registrations
            </span>
          </div>

          <button
            className="text-button"
            onClick={() => {
              setFilters({
                search: "",
                salesMember: "",
                program: "",
                course: "",
                status: "",
                date: "",
              });

              void getGroups().then(setGroups);
            }}
          >
            Clear filters
          </button>
        </div>

        <div className="groups-filter-grid">

          <label>
            Sales Team Member

            <select
              value={filters.salesMember}
              onChange={(event) =>
                setFilters({
                  ...filters,
                  salesMember:
                    event.target.value,
                })
              }
            >
              <option value="">
                All Members
              </option>
            </select>
          </label>

          <label className="group-search">
            <span>Search</span>

            <div>
              <Search size={16} />

              <input
                placeholder="Search college, group or ambassador"
                value={filters.search}
                onChange={(event) =>
                  setFilters({
                    ...filters,
                    search:
                      event.target.value,
                  })
                }
              />
            </div>
          </label>

          <label>
            Program

            <select
              value={filters.program}
              onChange={(event) =>
                setFilters({
                  ...filters,
                  program:
                    event.target.value,
                })
              }
            >
              <option value="">
                All Programs
              </option>

              <option>
                Training
              </option>

              <option>
                Internship
              </option>

              <option>
                Training + Internship
              </option>
            </select>
          </label>

          <label>
            Training/Internship Type

            <select
              value={filters.course}
              onChange={(event) =>
                setFilters({
                  ...filters,
                  course:
                    event.target.value,
                })
              }
            >
              <option value="">
                All
              </option>

              {courses.map((course) => (
                <option key={course}>
                  {course}
                </option>
              ))}
            </select>
          </label>

          <label>
            Status

            <select
              value={filters.status}
              onChange={(event) =>
                setFilters({
                  ...filters,
                  status:
                    event.target.value,
                })
              }
            >
              <option value="">
                All
              </option>

              <option>
                Active
              </option>

              <option>
                Paused
              </option>

              <option>
                Completed
              </option>
            </select>
          </label>

          <label>
            Date

            <select
              value={filters.date}
              onChange={(event) =>
                setFilters({
                  ...filters,
                  date:
                    event.target.value,
                })
              }
            >
              <option value="">
                All Time
              </option>

              <option>
                Today
              </option>

              <option>
                This Week
              </option>

              <option>
                This Month
              </option>
            </select>
          </label>

          <button
            className="primary-button filter-apply"
            onClick={() => void loadGroups()}
          >
            Apply filters
          </button>
        </div>
      </section>

      {/* ================= GROUP CARDS ================= */}

      <section className="groups-grid">

        {loading ? (
          <div className="empty-state-panel">
            <strong>
              Loading groups...
            </strong>
          </div>
        ) : groups.length ? (
          groups.map((group) => (
            <article
              className="group-card"
              key={group._id}
            >

              <div className="group-card-top">
                <div>
                  <span
                    className={`group-status ${group.status.toLowerCase()}`}
                  >
                    <i />
                    {group.status}
                  </span>

                  <h3>
                    {group.groupName}
                  </h3>

                  <p>
                    {group.description ||
                      "No description added."}
                  </p>
                </div>

                <button
                  className="icon-button"
                  aria-label="Group actions"
                >
                  <MoreHorizontal size={18} />
                </button>
              </div>

              <div className="group-meta">

                <div>
                  <span>
                    Campus Ambassador
                  </span>

                  <strong>
                    {group.ambassador.name}
                  </strong>

                  <small>
                    {group.ambassador.mobile}
                  </small>
                </div>

                <div>
                  <span>
                    College
                  </span>

                  <strong>
                    {group.collegeName}
                  </strong>

                  <small>
                    {group.collegeLocation ||
                      "Location not set"}
                  </small>
                </div>

                <div>
                  <span>
                    Program
                  </span>

                  <strong>
                    {group.course}
                  </strong>

                  <small>
                    {group.program} ·{" "}
                    {group.batch}
                  </small>
                </div>

                <div>
                  <span>
                    Mode
                  </span>

                  <strong>
                    {group.mode}
                  </strong>

                  <small>
                    Created{" "}
                    {formatDate(
                      group.createdAt
                    )}
                  </small>
                </div>

              </div>

              <div className="group-progress">

                <div>
                  <span>
                    Registrations
                  </span>

                  <strong>
                    {group.registrations}{" "}
                    <em>
                      /{" "}
                      {group.expectedStudents}
                    </em>
                  </strong>
                </div>

                <span>
                  {group.progress}%
                </span>

                <div className="progress-track">
                  <i
                    style={{
                      width: `${group.progress}%`,
                    }}
                  />
                </div>

              </div>

              <div className="group-students">
                <span>Students of {group.ambassador.name} ({group.registrations})</span>
                {group.students?.length ? (
                  <ol>
                    {group.students.map((student, index) => (
<<<<<<< HEAD
                      <li key={student.id ?? index}><strong>{student.name}</strong><small>{studentContact(student)}</small><small>{studentStudy(student)}</small></li>
=======
                      <li key={`${student}-${index}`}>{student}</li>
>>>>>>> origin/main
                    ))}
                  </ol>
                ) : (
                  <small>No students yet.</small>
                )}
              </div>

              <div className="group-links">

                <button
                  onClick={() => {
                    setDraftGroup(group);
                    setModal("draft");
                  }}
                >
                  <Share2 size={15} />
                  Share Invitation
                </button>

                <a
                  href={group.referralLink}
                  target="_blank"
                  rel="noreferrer"
                >
                  <ExternalLink size={15} />
                  Preview Page
                </a>

                <button
                  onClick={() =>
                    void openRegistrations(
                      group
                    )
                  }
                >
                  <Users size={15} />
                  View Registrations
                </button>

              </div>

              <div className="group-card-footer">

                <span>
                  Created by{" "}
                  <strong>
                    {group.createdBy?.fullName ||
                      "Sales team"}
                  </strong>
                </span>

                <div>

                  <button
                    title={
                      group.status ===
                      "Paused"
                        ? "Resume"
                        : "Pause"
                    }
                    onClick={() =>
                      void pause(group)
                    }
                  >
                    <Pause size={14} />
                  </button>

                  <button
                    title="Edit"
                    onClick={() =>
                      openEdit(group)
                    }
                  >
                    <Pencil size={14} />
                  </button>

                  <button
                    title="Delete"
                    onClick={() =>
                      void remove(group)
                    }
                  >
                    <Trash2 size={14} />
                  </button>

                </div>
              </div>

            </article>
          ))
        ) : (
          <div className="empty-state-panel groups-empty">
            <Users size={26} />

            <strong>
              No groups found
            </strong>

            <span>
              Create your first college group
              to start tracking registrations.
            </span>
          </div>
        )}

      </section>

      {/* ================= CREATE / EDIT GROUP ================= */}

      {modal === "form" ? (
        <div className="modal-backdrop">

          <form
            className="group-modal"
            onSubmit={submit}
          >

            <div className="modal-head">

              <div>
                <span className="page-kicker">
                  GROUP SETUP
                </span>

                <h3>
                  {editing
                    ? "Edit Group"
                    : "Create Group"}
                </h3>
              </div>

              <button
                type="button"
                className="icon-button"
                onClick={() =>
                  setModal(null)
                }
              >
                <X size={18} />
              </button>

            </div>

            <div className="group-form-grid">

              <label>
                Group Name *

                <input
                  required
                  value={form.groupName}
                  onChange={(event) =>
                    setField(
                      "groupName",
                      event.target.value
                    )
                  }
                  placeholder="JIT Full Stack Development 2026"
                />
              </label>

              <label>
                College Name *

                <input
                  required
                  value={form.collegeName}
                  onChange={(event) =>
                    setField(
                      "collegeName",
                      event.target.value
                    )
                  }
                  placeholder="Jhulelal Institute of Technology"
                />
              </label>

              <label>
                College Location

                <input
                  value={form.collegeLocation}
                  onChange={(event) =>
                    setField(
                      "collegeLocation",
                      event.target.value
                    )
                  }
                  placeholder="Nagpur, Maharashtra"
                />
              </label>

              <label>
                Campus Ambassador Name *

                <input
                  required
                  value={form.ambassador.name}
                  onChange={(event) =>
                    setAmbassador(
                      "name",
                      event.target.value
                    )
                  }
                  placeholder="Rahul Sharma"
                />
              </label>

              <label>
                Mobile Number *

                <input
                  required
                  value={form.ambassador.mobile}
                  onChange={(event) =>
                    setAmbassador(
                      "mobile",
                      event.target.value
                    )
                  }
                />
              </label>

              <label>
                Email

                <input
                  type="email"
                  value={form.ambassador.email}
                  onChange={(event) =>
                    setAmbassador(
                      "email",
                      event.target.value
                    )
                  }
                />
              </label>

              <label>
                Program *

                <select
                  value={form.program}
                  onChange={(event) =>
                    setField(
                      "program",
                      event.target.value
                    )
                  }
                >
                  <option>
                    Training
                  </option>

                  <option>
                    Internship
                  </option>

                  <option>
                    Training + Internship
                  </option>
                </select>
              </label>

              <label>
                Course *

                <select
                  value={form.course}
                  onChange={(event) =>
                    setField(
                      "course",
                      event.target.value
                    )
                  }
                >
                  {courses.map((course) => (
                    <option key={course}>
                      {course}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                Batch *

                <input
                  required
                  value={form.batch}
                  onChange={(event) =>
                    setField(
                      "batch",
                      event.target.value
                    )
                  }
                  placeholder="2026"
                />
              </label>

              <label>
                Mode

                <select
                  value={form.mode}
                  onChange={(event) =>
                    setField(
                      "mode",
                      event.target.value
                    )
                  }
                >
                  <option>
                    Online
                  </option>

                  <option>
                    Offline
                  </option>

                  <option>
                    Hybrid
                  </option>
                </select>
              </label>

              <label>
                Expected Students

                <input
                  type="number"
                  min="1"
                  required
                  value={
                    form.expectedStudents
                  }
                  onChange={(event) =>
                    setField(
                      "expectedStudents",
                      Number(
                        event.target.value
                      )
                    )
                  }
                />
              </label>

              <label>
                WhatsApp Group Link

                <input
                  type="url"
                  value={
                    form.whatsappGroupLink
                  }
                  onChange={(event) =>
                    setField(
                      "whatsappGroupLink",
                      event.target.value
                    )
                  }
                  placeholder="https://chat.whatsapp.com/..."
                />
              </label>

              <label>
                Campaign Start Date

                <input
                  type="date"
                  value={
                    form.campaignStartDate
                  }
                  onChange={(event) =>
                    setField(
                      "campaignStartDate",
                      event.target.value
                    )
                  }
                />
              </label>

              <label>
                Campaign End Date

                <input
                  type="date"
                  value={
                    form.campaignEndDate
                  }
                  onChange={(event) =>
                    setField(
                      "campaignEndDate",
                      event.target.value
                    )
                  }
                />
              </label>

              <label>
                Status

                <select
                  value={form.status}
                  onChange={(event) =>
                    setField(
                      "status",
                      event.target.value
                    )
                  }
                >
                  <option>
                    Active
                  </option>

                  <option>
                    Paused
                  </option>

                  <option>
                    Completed
                  </option>
                </select>
              </label>

              <label className="full-field">
                Group Description

                <textarea
                  value={form.description}
                  onChange={(event) =>
                    setField(
                      "description",
                      event.target.value
                    )
                  }
                  rows={3}
                />
              </label>

            </div>

            <div className="modal-actions">

              <button
                type="button"
                className="secondary-button"
                onClick={() =>
                  setModal(null)
                }
              >
                Cancel
              </button>

              <button
                type="submit"
                className="primary-button"
                disabled={saving}
              >
                {saving
                  ? "Saving..."
                  : editing
                    ? "Save changes"
                    : "Create Group"}
              </button>

            </div>

          </form>

        </div>
      ) : null}

      {/* ================= SHARE INVITATION ================= */}

      {modal === "draft" && draftGroup ? (
        <ReferralShareModal
          groupId={draftGroup._id}
          groupLabel={draftGroup.groupName}
          ambassadorName={draftGroup.ambassador?.name ?? ""}
          onClose={() => setModal(null)}
        />
      ) : null}


      {/* ================= REGISTRATIONS ================= */}

      {modal === "registrations" &&
      draftGroup ? (
        <div className="modal-backdrop">

          <div className="group-modal compact-modal">

            <div className="modal-head">

              <div>
                <span className="page-kicker">
                  REGISTRATIONS
                </span>

                <h3>
                  {draftGroup.groupName}
                </h3>
              </div>

              <button
                className="icon-button"
                onClick={() =>
                  setModal(null)
                }
              >
                <X size={18} />
              </button>

            </div>

            {registrations.length ? (
              <div className="registration-list">

                {registrations.map(
                  (student) => (
                    <div
                      key={student._id}
                    >

                      <div className="avatar avatar-small">
                        {(
                          student.fullName ||
                          student.name ||
                          "NA"
                        )
                          .slice(0, 2)
                          .toUpperCase()}
                      </div>

                      <span>
                        <strong>
                          {student.fullName ||
                            student.name ||
                            "Unnamed student"}
                        </strong>

<<<<<<< HEAD
                        <small>{studentContact(student)}</small>
                        <small>{studentStudy(student)}</small>
                        {student.whatsapp && <small>WhatsApp: {student.whatsapp}</small>}
                        {student.message && <small>Message: {student.message}</small>}
=======
                        <small>
                          {student.email ||
                            student.phone ||
                            "No contact"}
                        </small>
>>>>>>> origin/main
                      </span>

                    </div>
                  )
                )}

              </div>
            ) : (
              <div className="empty-state-panel">

                <strong>
                  No registrations yet
                </strong>

                <span>
                  Students will appear here
                  after using the referral
                  link.
                </span>

              </div>
            )}

          </div>

        </div>
      ) : null}

    </div>
  );
}