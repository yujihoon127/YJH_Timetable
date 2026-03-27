import { useState, useRef, DragEvent, MouseEvent } from 'react';
import './index.css';

const DAYS = ['월', '화', '수', '목', '금'];
const PERIODS = [1, 2, 3, 4, 5, 6, 7, 8];
const TOTAL_WEEKS = 25;

interface Instructor { id: string; name: string; }
interface Classroom { id: string; name: string; }
interface Subject { id: string; name: string; mainInstructor: string; mainLocation: string; }

interface ScheduleItem {
  id: string; unit_id: string; week: number; day: string; period: number;
  subject: string; instructor: string; location: string;
}

interface Course {
  id: string; name: string; startDate: string; endDate: string;
  status: 'saved' | 'editing'; isDeleted?: boolean; // 📌 삭제 여부(휴지통) 속성 추가
  schedule: ScheduleItem[];
}

const initialInstructors: Instructor[] = [{ id: 'inst1', name: '김교수' }, { id: 'inst2', name: '이강사' }, { id: 'inst3', name: '박특강' }];
const initialClassrooms: Classroom[] = [{ id: 'room1', name: '101호' }, { id: 'room2', name: '203호' }, { id: 'room3', name: '105호' }];
const initialSubjects: Subject[] = [
  { id: 'subj1', name: '프론트엔드 기초', mainInstructor: '김교수', mainLocation: '101호' },
  { id: 'subj2', name: 'UI/UX 디자인', mainInstructor: '이강사', mainLocation: '203호' },
];

export default function App() {
  const [courses, setCourses] = useState<Course[]>(() => {
    const saved = localStorage.getItem('timetable_courses');
    if (saved) return JSON.parse(saved);
    return [{ id: 'course_1', name: '풀스택 개발자 양성 과정 A', startDate: '2026-03-02', endDate: '2026-08-21', status: 'saved', isDeleted: false, schedule: [] }];
  });

  const [instructors, setInstructors] = useState<Instructor[]>(() => {
    const saved = localStorage.getItem('timetable_meta');
    return saved ? JSON.parse(saved).instructors : initialInstructors;
  });
  const [classrooms, setClassrooms] = useState<Classroom[]>(() => {
    const saved = localStorage.getItem('timetable_meta');
    return saved ? JSON.parse(saved).classrooms : initialClassrooms;
  });
  const [subjects, setSubjects] = useState<Subject[]>(() => {
    const saved = localStorage.getItem('timetable_meta');
    return saved ? JSON.parse(saved).subjects : initialSubjects;
  });

  const [viewMode, setViewMode] = useState<'course' | 'instructor' | 'classroom'>('course');
  const [activeCourseId, setActiveCourseId] = useState<string>(courses.find(c => !c.isDeleted)?.id || courses[0].id);
  const activeCourse = courses.find(c => c.id === activeCourseId) || courses[0];
  const [currentWeek, setCurrentWeek] = useState<number>(1);

  const [masterDate, setMasterDate] = useState<string>('2026-03-02'); 
  const [selectedInstructors, setSelectedInstructors] = useState<string[]>([instructors[0]?.name]); 
  const [selectedClassrooms, setSelectedClassrooms] = useState<string[]>([classrooms[0]?.name]); 

  const [newInstName, setNewInstName] = useState('');
  const [newRoomName, setNewRoomName] = useState('');
  const [newSubjName, setNewSubjName] = useState('');
  const [newSubjInstructor, setNewSubjInstructor] = useState(instructors[0]?.name || '');
  const [newSubjLocation, setNewSubjLocation] = useState(classrooms[0]?.name || '');
  const [dropBlockSize, setDropBlockSize] = useState<number>(4);

  const [splitModeUnit, setSplitModeUnit] = useState<string | null>(null);
  const pressTimer = useRef<NodeJS.Timeout | null>(null);

  // --- 날짜 포맷 헬퍼 함수 ---
  const getAbsoluteDate = (startDate: string, week: number, day: string) => {
    const d = new Date(startDate);
    const dayIndex = DAYS.indexOf(day);
    d.setDate(d.getDate() + (week - 1) * 7 + dayIndex);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };

  const getCourseDateString = (week: number, dayIndex: number, startDateStr: string) => {
    if (!startDateStr) return ''; 
    const date = new Date(startDateStr);
    date.setDate(date.getDate() + (week - 1) * 7 + dayIndex);
    return `${date.getMonth() + 1}/${date.getDate()}`;
  };

  const getMasterDateString = (dayIndex: number) => {
    if (!masterDate) return '';
    const d = new Date(masterDate);
    const day = d.getDay();
    const diff = d.getDate() - day + (day === 0 ? -6 : 1) + dayIndex; 
    const targetDate = new Date(d.setDate(diff));
    return `${targetDate.getMonth() + 1}/${targetDate.getDate()}`;
  };

  const getMasterWeekForCourse = (courseStartDate: string) => {
    if (!masterDate || !courseStartDate) return -1;
    const mDate = new Date(masterDate);
    const mDay = mDate.getDay();
    const mDiff = mDate.getDate() - mDay + (mDay === 0 ? -6 : 1);
    const masterMonday = new Date(mDate.setDate(mDiff));
    masterMonday.setHours(0,0,0,0);
    const cStart = new Date(courseStartDate);
    cStart.setHours(0,0,0,0);
    const diffDays = Math.floor((masterMonday.getTime() - cStart.getTime()) / (1000 * 60 * 60 * 24));
    return Math.floor(diffDays / 7) + 1; 
  };

  // 📌 1. 전체 과정의 중복(충돌) 현황을 스캔하는 함수
  const getAllGlobalConflicts = () => {
    const activeCourses = courses.filter(c => !c.isDeleted);
    const allSchedules = activeCourses.flatMap(c => 
      c.schedule.map(s => ({ ...s, courseId: c.id, courseName: c.name, absDate: getAbsoluteDate(c.startDate, s.week, s.day) }))
    );
    
    const conflictedScheduleIds = new Set<string>();
    const courseWarnings: Record<string, Set<string>> = {}; 

    for(let i=0; i<allSchedules.length; i++){
      for(let j=i+1; j<allSchedules.length; j++){
         const a = allSchedules[i];
         const b = allSchedules[j];
         // 다른 과정, 같은 날짜, 같은 교시, 같은 강사일 경우 중복!
         if(a.courseId !== b.courseId && a.absDate === b.absDate && a.period === b.period && a.instructor === b.instructor){
            conflictedScheduleIds.add(a.id);
            conflictedScheduleIds.add(b.id);
            
            const dateObj = new Date(a.absDate);
            const warningStr = `${a.instructor}-${dateObj.getMonth()+1}/${dateObj.getDate()}-수정필요`;

            if(!courseWarnings[a.courseId]) courseWarnings[a.courseId] = new Set();
            courseWarnings[a.courseId].add(warningStr);

            if(!courseWarnings[b.courseId]) courseWarnings[b.courseId] = new Set();
            courseWarnings[b.courseId].add(warningStr);
         }
      }
    }
    return { conflictedScheduleIds, courseWarnings };
  };

  const { conflictedScheduleIds, courseWarnings } = getAllGlobalConflicts();

  // 📌 2. 드래그 앤 드롭 시 타 과정과의 충돌을 미리 계산하는 헬퍼 함수
  const checkConflictsOnAction = (newSchedule: ScheduleItem[]) => {
    const otherCourses = courses.filter(c => c.id !== activeCourseId && !c.isDeleted);
    const conflicts: string[] = [];
    
    newSchedule.forEach(item => {
       const absDate = getAbsoluteDate(activeCourse.startDate, item.week, item.day);
       otherCourses.forEach(c => {
          c.schedule.forEach(s => {
             const sAbsDate = getAbsoluteDate(c.startDate, s.week, s.day);
             if (absDate === sAbsDate && item.period === s.period && item.instructor === s.instructor) {
                const dateObj = new Date(absDate);
                conflicts.push(`[${c.name}] ${item.instructor} 강사 (${dateObj.getMonth()+1}/${dateObj.getDate()} ${item.period}교시)`);
             }
          });
       });
    });
    return [...new Set(conflicts)];
  };

  // --- 과정 저장 및 상태 변경 ---
  const handleSaveAll = () => {
    const savedCourses = courses.map(c => ({ ...c, status: 'saved' as const }));
    setCourses(savedCourses);
    localStorage.setItem('timetable_courses', JSON.stringify(savedCourses));
    localStorage.setItem('timetable_meta', JSON.stringify({ instructors, classrooms, subjects }));
    alert('모든 데이터가 성공적으로 저장되었습니다! 💾');
  };

  const handleAddCourse = () => {
    const newCourse: Course = { id: `course_${Date.now()}`, name: `새로운 과정 ${courses.length + 1}`, startDate: '2026-03-02', endDate: '2026-08-21', status: 'editing', isDeleted: false, schedule: [] };
    setCourses([...courses, newCourse]);
    setActiveCourseId(newCourse.id);
  };

  // 📌 과정 휴지통 이동 (Soft Delete)
  const handleSoftDeleteCourse = (id: string, e: MouseEvent) => {
    e.stopPropagation();
    if (courses.filter(c => !c.isDeleted).length <= 1) {
      alert('최소 1개의 활성 과정은 남아있어야 합니다.'); return;
    }
    setCourses(prev => prev.map(c => c.id === id ? { ...c, isDeleted: true } : c));
    if (activeCourseId === id) {
      const nextActive = courses.find(c => c.id !== id && !c.isDeleted);
      if (nextActive) setActiveCourseId(nextActive.id);
    }
  };

  // 📌 과정 영구 삭제 (Hard Delete)
  const handleHardDeleteCourse = (id: string, e: MouseEvent) => {
    e.stopPropagation();
    if (window.confirm('이 과정을 영구적으로 삭제하시겠습니까?\n이 작업은 복구할 수 없습니다.')) {
      setCourses(prev => prev.filter(c => c.id !== id));
    }
  };

  const updateActiveCourse = (key: keyof Course, value: any) => { setCourses(prev => prev.map(c => c.id === activeCourseId ? { ...c, [key]: value, status: 'editing' } : c)); };
  
  const setSchedule = (nextSchedule: ScheduleItem[]) => {
    setCourses(prev => prev.map(c => c.id === activeCourseId ? { ...c, schedule: nextSchedule, status: 'editing' } : c));
  };

  const toggleInstructor = (name: string) => setSelectedInstructors(prev => prev.includes(name) ? prev.filter(n => n !== name) : [...prev, name]);
  const toggleClassroom = (name: string) => setSelectedClassrooms(prev => prev.includes(name) ? prev.filter(n => n !== name) : [...prev, name]);

  const handleAddInstructor = () => { if (newInstName.trim()) { setInstructors([...instructors, { id: `inst_${Date.now()}`, name: newInstName.trim() }]); setNewInstName(''); } };
  const handleAddClassroom = () => { if (newRoomName.trim()) { setClassrooms([...classrooms, { id: `room_${Date.now()}`, name: newRoomName.trim() }]); setNewRoomName(''); } };
  const handleAddSubject = () => { if (newSubjName.trim()) { setSubjects([...subjects, { id: `subj_${Date.now()}`, name: newSubjName.trim(), mainInstructor: newSubjInstructor, mainLocation: newSubjLocation }]); setNewSubjName(''); } };
  const handleDeleteInstructor = (id: string) => setInstructors(prev => prev.filter(inst => inst.id !== id));
  const handleDeleteClassroom = (id: string) => setClassrooms(prev => prev.filter(room => room.id !== id));
  const handleDeleteSubject = (id: string, e: MouseEvent) => { e.stopPropagation(); setSubjects(prev => prev.filter(subj => subj.id !== id)); };

  const handleDeleteScheduleUnit = (unit_id: string, e: MouseEvent) => { 
    e.stopPropagation(); 
    setSchedule(activeCourse.schedule.filter(item => item.unit_id !== unit_id)); 
  };

  // 📌 강사 변경 시 중복 검사 도입
  const handleScheduleChange = (scheduleId: string, key: 'instructor' | 'location', val: string) => { 
    const nextSchedule = activeCourse.schedule.map(item => item.id === scheduleId ? { ...item, [key]: val } : item);
    if (key === 'instructor') {
      const conflicts = checkConflictsOnAction(nextSchedule);
      if (conflicts.length > 0) {
        if (!window.confirm(`⚠️ [중복 배정 경고]\n\n해당 강사가 이미 다른 과정에 배정되어 있습니다:\n${conflicts.join('\n')}\n\n그래도 강제로 배정하시겠습니까? (수정필요 마크가 생성됩니다)`)) return;
      }
    }
    setSchedule(nextSchedule); 
  };

  const handleMouseDown = (unit_id: string) => { pressTimer.current = setTimeout(() => { setSplitModeUnit(unit_id); }, 1000); };
  const clearPressTimer = () => { if (pressTimer.current) { clearTimeout(pressTimer.current); pressTimer.current = null; } };
  const handleSplitInHalf = (unit_id: string, e: MouseEvent) => {
    e.stopPropagation();
    const itemsInUnit = activeCourse.schedule.filter(item => item.unit_id === unit_id).sort((a, b) => a.period - b.period);
    if (itemsInUnit.length > 1) {
      const splitStartPeriod = itemsInUnit[Math.floor(itemsInUnit.length / 2)].period;
      const newUnitId = `unit_${Date.now()}`;
      setSchedule(activeCourse.schedule.map(item => (item.unit_id === unit_id && item.period >= splitStartPeriod) ? { ...item, unit_id: newUnitId } : item));
    }
    setSplitModeUnit(null); 
  };

  const handleDragStart = (e: DragEvent<HTMLDivElement>, type: 'NEW_SUBJECT' | 'MOVE_UNIT', data: any, anchorPeriod?: number) => {
    clearPressTimer(); 
    if (type === 'MOVE_UNIT' && splitModeUnit === (data as ScheduleItem).unit_id) { e.preventDefault(); return; }
    if (type === 'MOVE_UNIT') {
      const item = data as ScheduleItem;
      const unitGroup = activeCourse.schedule.filter(s => s.unit_id === item.unit_id);
      e.dataTransfer.setData('application/json', JSON.stringify({ type, data: unitGroup, anchorPeriod: item.period }));
    } else {
      e.dataTransfer.setData('application/json', JSON.stringify({ type, data }));
    }
  };

  // 📌 드래그 앤 드롭 로직에 중복 검사 통합
  const handleDrop = (e: DragEvent<HTMLTableCellElement>, targetDay: string, targetPeriod: number) => {
    e.preventDefault();
    if (viewMode !== 'course') return; 
    const payloadData = e.dataTransfer.getData('application/json');
    if (!payloadData) return;
    const { type, data, anchorPeriod } = JSON.parse(payloadData);

    let nextSchedule = [...activeCourse.schedule];

    if (type === 'NEW_SUBJECT') {
      const subject = data as Subject;
      const newUnitId = `unit_${Date.now()}`;
      const newItems: ScheduleItem[] = [];
      for (let i = 0; i < dropBlockSize; i++) {
        if (targetPeriod + i > 8) break; 
        newItems.push({ id: `sch_${Date.now()}_${i}`, unit_id: newUnitId, week: currentWeek, day: targetDay, period: targetPeriod + i, subject: subject.name, instructor: subject.mainInstructor, location: subject.mainLocation });
      }
      const newPeriods = newItems.map(item => item.period);
      nextSchedule = nextSchedule.filter(item => !(item.week === currentWeek && item.day === targetDay && newPeriods.includes(item.period)));
      nextSchedule = [...nextSchedule, ...newItems];
    } 
    else if (type === 'MOVE_UNIT') {
      const draggedUnits = data as ScheduleItem[];
      const offset = targetPeriod - anchorPeriod; 
      if (draggedUnits.some(item => item.period + offset < 1 || item.period + offset > 8)) return;

      const draggedTargets = draggedUnits.map(item => ({ draggedId: item.id, oldDay: item.day, oldPeriod: item.period, newDay: targetDay, newPeriod: item.period + offset }));
      const targetExistingItems = nextSchedule.filter(item => item.week === currentWeek && draggedTargets.some(dt => dt.newDay === item.day && dt.newPeriod === item.period) && item.unit_id !== draggedUnits[0].unit_id);
      const displacedUnitId = `unit_disp_${Date.now()}`;

      nextSchedule = nextSchedule.map(item => {
        const draggedInfo = draggedTargets.find(dt => dt.draggedId === item.id);
        if (draggedInfo) return { ...item, day: draggedInfo.newDay, period: draggedInfo.newPeriod };
        const displacedInfo = targetExistingItems.find(t => t.id === item.id);
        if (displacedInfo) {
          const takingItem = draggedTargets.find(dt => dt.newDay === item.day && dt.newPeriod === item.period);
          if (takingItem) return { ...item, day: takingItem.oldDay, period: takingItem.oldPeriod, unit_id: displacedUnitId };
        }
        return item;
      });
    }

    // 📌 충돌 검사 실행
    const conflicts = checkConflictsOnAction(nextSchedule);
    if (conflicts.length > 0) {
      if (!window.confirm(`⚠️ [중복 배정 경고]\n\n다음 일정이 다른 과정의 강사 배정과 충돌합니다:\n${conflicts.join('\n')}\n\n그래도 강제로 배정하시겠습니까? (수정필요 마크가 생성됩니다)`)) {
        return; // 사용자가 취소하면 드롭 무효화
      }
    }
    
    setSchedule(nextSchedule);
  };

  const getCourseClass = (day: string, period: number) => activeCourse.schedule.find((s) => s.week === currentWeek && s.day === day && s.period === period);
  const getMasterClasses = (day: string, period: number, mode: 'instructor' | 'classroom') => {
    const classes: (ScheduleItem & { courseName: string })[] = [];
    courses.filter(c => !c.isDeleted).forEach(course => {
      const courseWeek = getMasterWeekForCourse(course.startDate); 
      if (courseWeek >= 1 && courseWeek <= TOTAL_WEEKS) {
        course.schedule.filter(s => s.week === courseWeek && s.day === day && s.period === period).forEach(match => {
          if (mode === 'instructor' && selectedInstructors.includes(match.instructor)) classes.push({ ...match, courseName: course.name });
          else if (mode === 'classroom' && selectedClassrooms.includes(match.location)) classes.push({ ...match, courseName: course.name });
        });
      }
    });
    return classes;
  };

  const activeCoursesList = courses.filter(c => !c.isDeleted);
  const pastCoursesList = courses.filter(c => c.isDeleted);

  return (
    <div className="layout-container" onClick={() => setSplitModeUnit(null)}>
      <div className="sidebar-left" onClick={(e) => e.stopPropagation()}>
        <div className="sidebar-tabs">
          <button className={viewMode === 'course' ? 'active' : ''} onClick={() => setViewMode('course')}>📂 과정별</button>
          <button className={viewMode === 'instructor' ? 'active' : ''} onClick={() => setViewMode('instructor')}>🧑‍🏫 강사별</button>
          <button className={viewMode === 'classroom' ? 'active' : ''} onClick={() => setViewMode('classroom')}>🏫 강의실별</button>
        </div>

        {viewMode === 'course' && (
          <>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '15px' }}>
              <h3 style={{ margin: 0, borderBottom: 'none', padding: 0 }}>진행 중인 과정</h3>
              <button onClick={handleAddCourse} className="add-course-btn">+ 새 과정</button>
            </div>
            <div className="course-list">
              {activeCoursesList.map(course => (
                <div key={course.id} className={`course-item ${course.id === activeCourseId ? 'active' : ''}`} onClick={() => setActiveCourseId(course.id)}>
                  <div className="course-item-header">
                    <strong>{course.name}</strong>
                    <div style={{ display: 'flex', gap: '5px', alignItems: 'center' }}>
                      <span className={`status-badge ${course.status}`}>{course.status === 'editing' ? '(수정)' : '(고정)'}</span>
                      {/* 📌 삭제 버튼 (휴지통으로 이동) */}
                      <button className="icon-btn trash-btn" onClick={(e) => handleSoftDeleteCourse(course.id, e)}>🗑️</button>
                    </div>
                  </div>
                  <div className="course-dates">{course.startDate} ~ {course.endDate}</div>
                  {/* 📌 해당 과정에 중복 에러가 있으면 경고 마크 출력 */}
                  {courseWarnings[course.id] && Array.from(courseWarnings[course.id]).map((warning, idx) => (
                    <div key={idx} className="conflict-warning-text">⚠️ {warning}</div>
                  ))}
                </div>
              ))}
            </div>

            {/* 📌 지난 과정 목록 (휴지통) */}
            {pastCoursesList.length > 0 && (
              <div style={{ marginTop: '30px' }}>
                <h3 style={{ margin: '0 0 10px 0', borderBottom: '1px solid #e2e8f0', paddingBottom: '10px', color: '#64748b' }}>🗑️ 지난 과정 목록</h3>
                <div className="course-list" style={{ opacity: 0.7 }}>
                  {pastCoursesList.map(course => (
                    <div key={course.id} className="course-item past-course">
                      <div className="course-item-header">
                        <strong style={{ textDecoration: 'line-through' }}>{course.name}</strong>
                        {/* 📌 영구 삭제 버튼 */}
                        <button className="icon-btn delete-hard-btn" onClick={(e) => handleHardDeleteCourse(course.id, e)}>❌ 영구삭제</button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        )}

        {viewMode === 'instructor' && (
          <>
            <h3 style={{ margin: '0 0 15px 0', borderBottom: 'none' }}>다중 선택 (강사)</h3>
            <div className="course-list">
              {instructors.map(inst => (
                <label key={inst.id} className="course-item checkbox-label">
                  <input type="checkbox" checked={selectedInstructors.includes(inst.name)} onChange={() => toggleInstructor(inst.name)} />
                  <strong>{inst.name}</strong>
                </label>
              ))}
            </div>
          </>
        )}

        {viewMode === 'classroom' && (
          <>
            <h3 style={{ margin: '0 0 15px 0', borderBottom: 'none' }}>다중 선택 (강의실)</h3>
            <div className="course-list">
              {classrooms.map(room => (
                <label key={room.id} className="course-item checkbox-label">
                  <input type="checkbox" checked={selectedClassrooms.includes(room.name)} onChange={() => toggleClassroom(room.name)} />
                  <strong>{room.name}</strong>
                </label>
              ))}
            </div>
          </>
        )}
      </div>

      <div className="center-panel">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h1>
            {viewMode === 'course' && `📅 과정 주간 시간표`}
            {viewMode === 'instructor' && `🔍 강사별 통합 배정 조회`}
            {viewMode === 'classroom' && `🔍 강의실별 통합 배정 조회`}
          </h1>
          {viewMode === 'course' && <button onClick={handleSaveAll} className="save-all-btn">💾 전체 저장</button>}
        </div>
        
        <div className="info-box">
          {viewMode === 'course' ? (
            <>
              <div className="flex-row">
                <div className="input-group"><span className="label">과정명:</span><input type="text" value={activeCourse.name} onChange={(e) => updateActiveCourse('name', e.target.value)} /></div>
                <div className="input-group"><span className="label">주차:</span><select value={currentWeek} onChange={(e) => setCurrentWeek(Number(e.target.value))}>{Array.from({ length: TOTAL_WEEKS }, (_, i) => i + 1).map((w) => <option key={w} value={w}>{w}주차</option>)}</select></div>
              </div>
              <div className="flex-row border-top">
                <div className="input-group"><span className="label">시작일:</span><input type="date" value={activeCourse.startDate} onChange={(e) => updateActiveCourse('startDate', e.target.value)} /></div>
                <div className="input-group"><span className="label">종료일:</span><input type="date" value={activeCourse.endDate} onChange={(e) => updateActiveCourse('endDate', e.target.value)} /></div>
              </div>
            </>
          ) : (
            <div className="flex-row">
              <div className="input-group">
                <span className="label">조회 일자(달력):</span>
                <input type="date" value={masterDate} onChange={(e) => setMasterDate(e.target.value)} style={{ padding: '8px', fontSize: '15px' }} />
                <span style={{ marginLeft: '15px', color: '#64748b', fontSize: '0.9em' }}>* 선택한 날짜가 포함된 한 주(월~금)의 일정을 자동으로 불러옵니다.</span>
              </div>
            </div>
          )}
        </div>

        <table className="timetable">
          <thead>
            <tr>
              <th>교시/요일</th>
              {DAYS.map((day, i) => (
                <th key={day}>
                  {day} <br />
                  <span className="date-sub">
                    ({viewMode === 'course' ? getCourseDateString(currentWeek, i, activeCourse.startDate) : getMasterDateString(i)})
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {PERIODS.map((period) => (
              <tr key={period}>
                <td className="period-col">{period}교시</td>
                {DAYS.map((day) => {
                  
                  if (viewMode === 'course') {
                    const classItem = getCourseClass(day, period);
                    const isNextSameUnit = getCourseClass(day, period + 1)?.unit_id === classItem?.unit_id;
                    const isPrevSameUnit = getCourseClass(day, period - 1)?.unit_id === classItem?.unit_id;
                    // 📌 충돌 여부 확인하여 카드에 빨간 테두리 씌우기
                    const isConflicted = classItem && conflictedScheduleIds.has(classItem.id);

                    return (
                      <td key={`${day}-${period}`} className="drop-zone" onDragOver={(e) => e.preventDefault()} onDrop={(e) => handleDrop(e, day, period)} style={{ padding: '0px' }}>
                        {classItem ? (
                          <div
                            className={`class-card ${isNextSameUnit ? 'merge-bottom' : ''} ${isPrevSameUnit ? 'merge-top' : ''} ${isConflicted ? 'conflicted-card' : ''}`}
                            draggable={splitModeUnit !== classItem.unit_id} 
                            onMouseDown={() => handleMouseDown(classItem.unit_id)}
                            onMouseUp={clearPressTimer} onMouseLeave={clearPressTimer} onClick={(e) => e.stopPropagation()} 
                            onDragStart={(e) => handleDragStart(e, 'MOVE_UNIT', classItem, classItem.period)}
                          >
                            {!isPrevSameUnit && (
                              <div className="card-header">
                                <div className="subject">{classItem.subject}</div>
                                <button className="delete-btn" onClick={(e) => handleDeleteScheduleUnit(classItem.unit_id, e)}>✕</button>
                              </div>
                            )}
                            <div className="details" style={{ opacity: isPrevSameUnit ? 0.7 : 1 }}>
                              <select className="inline-select" value={classItem.instructor} onChange={(e) => handleScheduleChange(classItem.id, 'instructor', e.target.value)} onClick={(e) => e.stopPropagation()}>{instructors.map(inst => <option key={inst.id} value={inst.name}>{inst.name}</option>)}</select>
                              <select className="inline-select" value={classItem.location} onChange={(e) => handleScheduleChange(classItem.id, 'location', e.target.value)} onClick={(e) => e.stopPropagation()}>{classrooms.map(room => <option key={room.id} value={room.name}>{room.name}</option>)}</select>
                            </div>
                            {splitModeUnit === classItem.unit_id && (
                              <div className="split-overlay" style={{ flexDirection: 'row', gap: '8px' }}>
                                <button onClick={(e) => handleSplitInHalf(classItem.unit_id, e)}>✂️ 반으로 쪼개기</button>
                                <button onClick={(e) => { e.stopPropagation(); setSplitModeUnit(null); }} style={{ backgroundColor: '#64748b' }}>취소</button>
                              </div>
                            )}
                          </div>
                        ) : ( <div className="empty-cell">비어있음</div> )}
                      </td>
                    );
                  } 
                  
                  else if (viewMode === 'instructor') {
                    const classes = getMasterClasses(day, period, 'instructor');
                    const instCounts = classes.reduce((acc, c) => { acc[c.instructor] = (acc[c.instructor] || 0) + 1; return acc; }, {} as Record<string, number>);

                    return (
                      <td key={`${day}-${period}`} style={{ padding: '2px', height: '110px', verticalAlign: 'top' }}>
                        {classes.length > 0 ? (
                          <div className="master-grid-container">
                            {classes.slice(0, 12).map((cls, idx) => {
                              const isConflict = instCounts[cls.instructor] > 1;
                              return (
                                <div key={idx} className={`micro-card ${isConflict ? 'micro-conflict' : 'micro-normal'}`}>
                                  <span className="micro-subject">{cls.subject.substring(0, 2)}</span>
                                  <span className="micro-instructor">{cls.instructor}</span>
                                </div>
                              );
                            })}
                          </div>
                        ) : ( <div className="empty-cell"></div> )}
                      </td>
                    );
                  }

                  else if (viewMode === 'classroom') {
                    const classes = getMasterClasses(day, period, 'classroom');
                    const locCounts = classes.reduce((acc, c) => { acc[c.location] = (acc[c.location] || 0) + 1; return acc; }, {} as Record<string, number>);
                    const isConflict = Object.values(locCounts).some(v => v > 1);

                    return (
                      <td key={`${day}-${period}`} style={{ padding: '4px', backgroundColor: isConflict ? '#fef2f2' : 'transparent' }}>
                        {classes.length > 0 ? (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', height: '100%' }}>
                            {classes.map((cls, idx) => (
                              <div key={idx} className={`class-card readonly-card ${isConflict ? 'conflict-border' : 'master-room-border'}`}>
                                <div className="course-name-tag">{cls.courseName}</div>
                                <div className="details-text" style={{ color: '#166534' }}>{cls.location}</div>
                              </div>
                            ))}
                            {isConflict && <div style={{ fontSize: '0.7em', color: '#ef4444', fontWeight: 'bold' }}>⚠️ 강의실 중복!</div>}
                          </div>
                        ) : ( <div className="empty-cell"></div> )}
                      </td>
                    );
                  }

                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="right-panel" onClick={(e) => e.stopPropagation()}>
        <div className="side-box">
          <h3>📚 교과목 관리</h3>
          <div className="add-form stacked-form">
            <input type="text" placeholder="새 과목명" value={newSubjName} onChange={(e) => setNewSubjName(e.target.value)} />
            <div className="form-row">
              <select value={newSubjInstructor} onChange={(e) => setNewSubjInstructor(e.target.value)}>{instructors.map(inst => <option key={inst.id} value={inst.name}>{inst.name}</option>)}</select>
              <select value={newSubjLocation} onChange={(e) => setNewSubjLocation(e.target.value)}>{classrooms.map(room => <option key={room.id} value={room.name}>{room.name}</option>)}</select>
              <button onClick={handleAddSubject}>등록</button>
            </div>
          </div>
          <div className="block-size-selector">
            <strong>드래그 단위:</strong>
            <label><input type="radio" checked={dropBlockSize === 1} onChange={() => setDropBlockSize(1)} /> 1h</label>
            <label><input type="radio" checked={dropBlockSize === 2} onChange={() => setDropBlockSize(2)} /> 2h</label>
            <label><input type="radio" checked={dropBlockSize === 4} onChange={() => setDropBlockSize(4)} /> 4h</label>
          </div>
          <div className="subject-list">
            {subjects.map((subj) => (
              <div key={subj.id} className="subject-item" draggable onDragStart={(e) => handleDragStart(e, 'NEW_SUBJECT', subj)}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <strong>{subj.name}</strong><button className="delete-list-btn" onClick={(e) => handleDeleteSubject(subj.id, e)}>✕</button>
                </div>
                <span className="main-inst">주강사: {subj.mainInstructor} | 강의실: {subj.mainLocation}</span>
              </div>
            ))}
          </div>
        </div>
        <div className="side-box">
          <h3>🧑‍🏫 교강사 풀 관리</h3>
          <div className="add-form"><input type="text" value={newInstName} onChange={(e) => setNewInstName(e.target.value)} /><button onClick={handleAddInstructor}>추가</button></div>
          <div className="instructor-tags">{instructors.map((inst) => <span key={inst.id} className="inst-tag">{inst.name}<span className="delete-tag-btn" onClick={() => handleDeleteInstructor(inst.id)}>✕</span></span>)}</div>
        </div>
        <div className="side-box">
          <h3>🏫 강의실 관리</h3>
          <div className="add-form"><input type="text" value={newRoomName} onChange={(e) => setNewRoomName(e.target.value)} /><button onClick={handleAddClassroom}>추가</button></div>
          <div className="instructor-tags">{classrooms.map((room) => <span key={room.id} className="inst-tag room-tag">{room.name}<span className="delete-tag-btn" onClick={() => handleDeleteClassroom(room.id)}>✕</span></span>)}</div>
        </div>
      </div>
    </div>
  );
}